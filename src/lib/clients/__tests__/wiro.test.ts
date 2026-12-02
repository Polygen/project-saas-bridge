import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  WiroError,
  createWiroAuthHeaders,
  createWiroClient,
} from "@/lib/clients/wiro";

describe("Wiro client", () => {
  it("computes HMAC-SHA256 auth headers per Wiro API spec", () => {
    const headers = createWiroAuthHeaders("my-key", "my-secret", "1700000000");
    const expectedSig = createHmac("sha256", "my-key")
      .update("my-secret1700000000")
      .digest("hex");

    expect(headers).toEqual({
      "Content-Type": "application/json",
      "x-api-key": "my-key",
      "x-nonce": "1700000000",
      "x-signature": expectedSig,
    });
  });

  it("throws MISSING_CREDENTIALS when WIRO_API_KEY or WIRO_API_SECRET is missing", async () => {
    const prevKey = process.env.WIRO_API_KEY;
    const prevSecret = process.env.WIRO_API_SECRET;
    delete process.env.WIRO_API_KEY;
    delete process.env.WIRO_API_SECRET;
    try {
      const client = createWiroClient({ fetchFn: vi.fn() });
      await expect(client.generateText("hello")).rejects.toMatchObject({
        name: "WiroError",
        code: "MISSING_CREDENTIALS",
      });
    } finally {
      if (prevKey !== undefined) process.env.WIRO_API_KEY = prevKey;
      if (prevSecret !== undefined) process.env.WIRO_API_SECRET = prevSecret;
    }
  });

  it("submits a task, polls Task/Detail until task_postprocess_end, and returns text", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            result: true,
            taskid: "task-1",
            socketaccesstoken: "tok-abc",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            result: true,
            tasklist: [{ id: "task-1", status: "task_start", pexit: "" }],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            result: true,
            tasklist: [
              {
                id: "task-1",
                status: "task_postprocess_end",
                pexit: "0",
                debugoutput: "Hello from Wiro",
              },
            ],
          }),
          { status: 200 },
        ),
      );

    const client = createWiroClient({
      apiKey: "k",
      apiSecret: "s",
      model: "google/gemini-2.5-flash",
      pollIntervalMs: 0,
      fetchFn,
    });

    const text = await client.generateText("Say hello");
    expect(text).toBe("Hello from Wiro");
    expect(fetchFn).toHaveBeenCalledTimes(3);

    const [runUrl, runInit] = fetchFn.mock.calls[0];
    expect(runUrl).toBe("https://api.wiro.ai/v1/Run/google/gemini-2.5-flash");
    expect(runInit?.method).toBe("POST");
    expect((runInit?.headers as Record<string, string>)["x-api-key"]).toBe("k");
    expect((runInit?.headers as Record<string, string>)["x-signature"]).toMatch(
      /^[0-9a-f]{64}$/,
    );

    const [detailUrl, detailInit] = fetchFn.mock.calls[1];
    expect(detailUrl).toBe("https://api.wiro.ai/v1/Task/Detail");
    expect(JSON.parse(String(detailInit?.body))).toEqual({
      tasktoken: "tok-abc",
    });
  });

  it("extracts text from outputs array when debugoutput is absent", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ result: true, socketaccesstoken: "tok-2" }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            result: true,
            tasklist: [
              {
                id: "task-2",
                status: "task_postprocess_end",
                pexit: "0",
                outputs: [{ text: "Output from array" }],
              },
            ],
          }),
          { status: 200 },
        ),
      );

    const client = createWiroClient({
      apiKey: "k",
      apiSecret: "s",
      pollIntervalMs: 0,
      fetchFn,
    });

    const text = await client.generateText("Prompt");
    expect(text).toBe("Output from array");
  });

  it("parses fenced JSON and validates against Zod schema in generateJson", async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          result: true,
          output: '```json\n{"name":"Widget","price":99.5}\n```',
        }),
        { status: 200 },
      ),
    );

    const client = createWiroClient({
      apiKey: "k",
      apiSecret: "s",
      fetchFn,
    });

    const schema = z.object({ name: z.string(), price: z.number() });
    const result = await client.generateJson("Extract item", schema);
    expect(result).toEqual({ name: "Widget", price: 99.5 });
  });

  it("throws INVALID_JSON when generateJson receives non-JSON text", async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({ result: true, output: "not json at all" }),
        { status: 200 },
      ),
    );

    const client = createWiroClient({ apiKey: "k", apiSecret: "s", fetchFn });
    const schema = z.object({ name: z.string() });

    await expect(client.generateJson("Extract", schema)).rejects.toMatchObject({
      name: "WiroError",
      code: "INVALID_JSON",
    });
  });

  it("throws SCHEMA_VALIDATION_ERROR when JSON fails Zod validation", async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({ result: true, output: '{"name":123}' }),
        { status: 200 },
      ),
    );

    const client = createWiroClient({ apiKey: "k", apiSecret: "s", fetchFn });
    const schema = z.object({ name: z.string() });

    await expect(client.generateJson("Extract", schema)).rejects.toMatchObject({
      name: "WiroError",
      code: "SCHEMA_VALIDATION_ERROR",
    });
  });

  it("throws TASK_FAILED when polled task terminates with non-zero pexit or error status", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ result: true, socketaccesstoken: "tok-fail" }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            result: true,
            tasklist: [
              {
                id: "t-fail",
                status: "task_postprocess_end",
                pexit: "1",
                debugerror: "Model error",
              },
            ],
          }),
          { status: 200 },
        ),
      );

    const client = createWiroClient({
      apiKey: "k",
      apiSecret: "s",
      pollIntervalMs: 0,
      fetchFn,
    });

    await expect(client.generateText("fail")).rejects.toMatchObject({
      name: "WiroError",
      code: "TASK_FAILED",
    });
  });

  it("throws HTTP_ERROR on non-2xx response", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }));

    const client = createWiroClient({ apiKey: "k", apiSecret: "s", fetchFn });

    let caught: unknown;
    try {
      await client.generateText("hi");
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(WiroError);
    expect((caught as WiroError).code).toBe("HTTP_ERROR");
    expect((caught as WiroError).status).toBe(401);
  });

  it("throws TIMEOUT when request aborts due to timeoutMs", async () => {
    const fetchFn = vi.fn().mockImplementation(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const abortErr = new Error("Aborted");
            abortErr.name = "AbortError";
            reject(abortErr);
          });
        }),
    );

    const client = createWiroClient({
      apiKey: "k",
      apiSecret: "s",
      timeoutMs: 25,
      fetchFn,
    });

    await expect(client.generateText("slow")).rejects.toMatchObject({
      name: "WiroError",
      code: "TIMEOUT",
    });
  });

  it("defaults to google/gemini-3-flash when no model or WIRO_LLM_MODEL is set", async () => {
    const prevModel = process.env.WIRO_LLM_MODEL;
    delete process.env.WIRO_LLM_MODEL;
    try {
      const fetchFn = vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ result: true, output: "ok" }), {
          status: 200,
        }),
      );

      const client = createWiroClient({
        apiKey: "k",
        apiSecret: "s",
        fetchFn,
      });

      await expect(client.generateText("ping")).resolves.toBe("ok");
      const [runUrl] = fetchFn.mock.calls[0];
      expect(runUrl).toBe("https://api.wiro.ai/v1/Run/google/gemini-3-flash");
    } finally {
      if (prevModel !== undefined) process.env.WIRO_LLM_MODEL = prevModel;
    }
  });

  it("sends systemInstructions, default thinkingLevel=minimal, and temperature=0.2 for google/gemini-3-flash", async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ result: true, output: '{"ok":true}' }), {
        status: 200,
      }),
    );

    const client = createWiroClient({
      apiKey: "k",
      apiSecret: "s",
      fetchFn,
    });

    await client.generateText("User request", {
      systemPrompt: "Return JSON with key ok.",
    });

    const [, runInit] = fetchFn.mock.calls[0];
    const body = JSON.parse(String(runInit?.body)) as Record<string, unknown>;
    expect(body.systemInstructions).toBe("Return JSON with key ok.");
    expect(body.thinkingLevel).toBe("minimal");
    expect(body.temperature).toBe(0.2);
    expect(body.prompt).toBe("User request");
  });

  it("allows overriding thinkingLevel and temperature and prepends systemPrompt for non-gemini models", async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ result: true, output: "ok" }), {
        status: 200,
      }),
    );

    const client = createWiroClient({
      apiKey: "k",
      apiSecret: "s",
      model: "openai/gpt-4o",
      fetchFn,
    });

    await client.generateText("User request", {
      systemPrompt: "Be concise.",
      thinkingLevel: "high",
      temperature: 0.7,
    });

    const [, runInit] = fetchFn.mock.calls[0];
    const body = JSON.parse(String(runInit?.body)) as Record<string, unknown>;
    expect(body.systemInstructions).toBe("Be concise.");
    expect(body.thinkingLevel).toBe("high");
    expect(body.temperature).toBe(0.7);
    expect(String(body.prompt)).toContain("Be concise.");
    expect(String(body.prompt)).toContain("User request");
  });
});
