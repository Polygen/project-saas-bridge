import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  WIRO_WORKFLOWS,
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

  it("defaults to google/gemini-3-flash when no model, WIRO_MODEL, or WIRO_LLM_MODEL is set", async () => {
    const prevWiroModel = process.env.WIRO_MODEL;
    const prevModel = process.env.WIRO_LLM_MODEL;
    delete process.env.WIRO_MODEL;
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
      if (prevWiroModel !== undefined) process.env.WIRO_MODEL = prevWiroModel;
      if (prevModel !== undefined) process.env.WIRO_LLM_MODEL = prevModel;
    }
  });

  it("supports WIRO_MODEL env override", async () => {
    const prevWiroModel = process.env.WIRO_MODEL;
    const prevLlmModel = process.env.WIRO_LLM_MODEL;
    process.env.WIRO_MODEL = "google/gemini-3-pro";
    process.env.WIRO_LLM_MODEL = "google/gemini-2.5-flash";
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
      expect(runUrl).toBe("https://api.wiro.ai/v1/Run/google/gemini-3-pro");
    } finally {
      if (prevWiroModel === undefined) {
        delete process.env.WIRO_MODEL;
      } else {
        process.env.WIRO_MODEL = prevWiroModel;
      }
      if (prevLlmModel === undefined) {
        delete process.env.WIRO_LLM_MODEL;
      } else {
        process.env.WIRO_LLM_MODEL = prevLlmModel;
      }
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

  it("exports WIRO_WORKFLOWS constants with expected default slugs", () => {
    expect(WIRO_WORKFLOWS.acquisition).toBe(
      "acquisition-intelligence-workflow-h9bsK",
    );
    expect(WIRO_WORKFLOWS.sales).toBe("sales-intelligence-workflow-2y57Y");
    expect(WIRO_WORKFLOWS.creative).toBe("creative-intelligence-workflow-WQG17");
    expect(WIRO_WORKFLOWS.creativeQc).toBe(
      "creative-quality-check-workflow-205RU",
    );
  });

  it("forwards inputAll for multimodal requests and aborts on external AbortSignal", async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ result: true, output: "ok" }), {
        status: 200,
      }),
    );

    const client = createWiroClient({ apiKey: "k", apiSecret: "s", fetchFn });
    await client.generateText("Describe image", {
      inputAll: ["https://example.com/image.jpg"],
    });

    const [, runInit] = fetchFn.mock.calls[0];
    const body = JSON.parse(String(runInit?.body)) as Record<string, unknown>;
    expect(body.inputAll).toEqual(["https://example.com/image.jpg"]);

    const ac = new AbortController();
    ac.abort();
    await expect(
      client.generateText("Aborted", { signal: ac.signal }),
    ).rejects.toMatchObject({
      name: "WiroError",
      code: "TIMEOUT",
    });
  });

  it("runs a Wiro workflow via /v1/Workflow/Run and polls /v1/Workflow/RunDetail", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            result: true,
            errors: [],
            workflowtoken: "wf-tok-1",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            result: true,
            workflowrun: { status: "running" },
            workflowrunnodes: [],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            result: true,
            workflowrun: {
              status: "completed",
              failedNodeCount: 0,
              contents: {
                output: {
                  praises: "$node-praises.outputs",
                  result: "$node-answer.result",
                },
              },
            },
            workflowrunnodes: [
              {
                nodeId: "node-praises",
                status: "completed",
                outputs: [
                  {
                    contenttype: "raw",
                    content: {
                      answer: ['[{"text":"Hızlı","category":"praise"}]'],
                    },
                  },
                ],
              },
              {
                nodeId: "node-answer",
                status: "completed",
                outputs: {
                  result: ['{"ok":true}'],
                },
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

    const output = await client.runWorkflow(
      WIRO_WORKFLOWS.sales,
      { product_json: "{}" },
      { timeoutMs: 5000 },
    );

    expect(output).toEqual({
      praises: [{ text: "Hızlı", category: "praise" }],
      result: { ok: true },
    });

    const [runUrl, runInit] = fetchFn.mock.calls[0];
    expect(runUrl).toBe("https://api.wiro.ai/v1/Workflow/Run");
    expect(JSON.parse(String(runInit?.body))).toEqual({
      slug: "sales-intelligence-workflow-2y57Y",
      input: { product_json: "{}" },
    });

    const [detailUrl, detailInit] = fetchFn.mock.calls[1];
    expect(detailUrl).toBe("https://api.wiro.ai/v1/Workflow/RunDetail");
    expect(JSON.parse(String(detailInit?.body))).toEqual({
      workflowtoken: "wf-tok-1",
    });
  });

  it("throws TASK_FAILED when workflow run fails or returns failed status", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            result: true,
            workflowtoken: "wf-fail",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            result: true,
            workflowrun: { status: "failed", failedNodeCount: 1 },
            workflowrunnodes: [
              { nodeId: "node-1", status: "failed", error: "Node exploded" },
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

    await expect(
      client.runWorkflow(WIRO_WORKFLOWS.acquisition, { operation: "test" }),
    ).rejects.toMatchObject({
      name: "WiroError",
      code: "TASK_FAILED",
    });
  });

  describe("concurrency semaphore and code:96 retry/backoff", () => {
    const flushMicrotasks = async () => {
      for (let i = 0; i < 10; i++) {
        await Promise.resolve();
      }
    };

    it("queues concurrent runs process-wide according to WIRO_MAX_CONCURRENCY", async () => {
      const prevMax = process.env.WIRO_MAX_CONCURRENCY;
      process.env.WIRO_MAX_CONCURRENCY = "2";

      let inFlight = 0;
      let maxObservedInFlight = 0;
      const resolvers: Array<() => void> = [];

      const fetchFn = vi.fn().mockImplementation((url: string) => {
        if (url.endsWith("/Workflow/RunDetail")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                result: true,
                workflowrun: {
                  status: "completed",
                  failedNodeCount: 0,
                  contents: { output: {} },
                },
                workflowrunnodes: [],
              }),
              { status: 200 },
            ),
          );
        }
        return new Promise<Response>((resolve) => {
          inFlight++;
          maxObservedInFlight = Math.max(maxObservedInFlight, inFlight);
          resolvers.push(() => {
            inFlight--;
            const body = url.endsWith("/Workflow/Run")
              ? { result: true, workflowtoken: "wf-tok" }
              : { result: true, output: "ok" };
            resolve(new Response(JSON.stringify(body), { status: 200 }));
          });
        });
      });

      try {
        // Two separate client instances share the process-wide semaphore
        const clientA = createWiroClient({
          apiKey: "k",
          apiSecret: "s",
          fetchFn,
        });
        const clientB = createWiroClient({
          apiKey: "k",
          apiSecret: "s",
          fetchFn,
        });

        const p1 = clientA.generateText("1");
        const p2 = clientB.generateText("2");
        const p3 = clientA.runWorkflow("wf-1", {});
        const p4 = clientB.generateText("4");

        // Wait for the first 2 slots to enter fetchFn
        await flushMicrotasks();

        expect(maxObservedInFlight).toBe(2);
        expect(fetchFn).toHaveBeenCalledTimes(2);

        // Complete first two; remaining two should enter
        resolvers.shift()?.();
        resolvers.shift()?.();
        await flushMicrotasks();

        expect(maxObservedInFlight).toBe(2);
        expect(fetchFn).toHaveBeenCalledTimes(4);

        resolvers.shift()?.();
        resolvers.shift()?.();

        await expect(Promise.all([p1, p2, p3, p4])).resolves.toHaveLength(4);
      } finally {
        if (prevMax === undefined) {
          delete process.env.WIRO_MAX_CONCURRENCY;
        } else {
          process.env.WIRO_MAX_CONCURRENCY = prevMax;
        }
      }
    });

    it("releases semaphore slot on failure and aborts queued requests via AbortSignal", async () => {
      const prevMax = process.env.WIRO_MAX_CONCURRENCY;
      process.env.WIRO_MAX_CONCURRENCY = "1";

      let rejectFirst!: (err: Error) => void;
      const fetchFn = vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise<Response>((_resolve, reject) => {
              rejectFirst = reject;
            }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ result: true, output: "recovered" }), {
            status: 200,
          }),
        );

      try {
        const client = createWiroClient({
          apiKey: "k",
          apiSecret: "s",
          fetchFn,
        });

        const ac = new AbortController();
        const p1 = client.generateText("first");
        const p2 = client.generateText("aborted-in-queue", {
          signal: ac.signal,
        });
        const p3 = client.generateText("third");

        await flushMicrotasks();
        expect(fetchFn).toHaveBeenCalledTimes(1);

        // Abort p2 while it is still waiting in the semaphore queue
        ac.abort();
        await expect(p2).rejects.toMatchObject({
          name: "WiroError",
          code: "TIMEOUT",
        });

        // Fail p1; slot must be released so p3 runs and succeeds
        rejectFirst(new Error("boom"));
        await expect(p1).rejects.toMatchObject({
          name: "WiroError",
          code: "NETWORK_ERROR",
        });
        await expect(p3).resolves.toBe("recovered");
        expect(fetchFn).toHaveBeenCalledTimes(2);
      } finally {
        if (prevMax === undefined) {
          delete process.env.WIRO_MAX_CONCURRENCY;
        } else {
          process.env.WIRO_MAX_CONCURRENCY = prevMax;
        }
      }
    });

    it("retries code:96 errors on /v1/Run/* with exponential backoff and succeeds", async () => {
      vi.useFakeTimers();
      try {
        const fetchFn = vi
          .fn()
          .mockResolvedValueOnce(
            new Response(
              JSON.stringify({
                result: false,
                errors: [{ code: 96, message: "Concurrent task limit" }],
              }),
              { status: 200 },
            ),
          )
          .mockResolvedValueOnce(
            new Response(
              JSON.stringify({
                result: false,
                errors: [{ code: 96, message: "Concurrent task limit" }],
              }),
              { status: 200 },
            ),
          )
          .mockResolvedValueOnce(
            new Response(JSON.stringify({ result: true, output: "ok-retry" }), {
              status: 200,
            }),
          );

        const client = createWiroClient({
          apiKey: "k",
          apiSecret: "s",
          fetchFn,
        });

        const promise = client.generateText("retry me");
        await vi.advanceTimersByTimeAsync(1500);
        expect(fetchFn).toHaveBeenCalledTimes(2);

        await vi.advanceTimersByTimeAsync(3000);
        expect(fetchFn).toHaveBeenCalledTimes(3);

        await expect(promise).resolves.toBe("ok-retry");
      } finally {
        vi.useRealTimers();
      }
    });

    it("exhausts 3 retries on persistent code:96 errors and throws TASK_FAILED", async () => {
      vi.useFakeTimers();
      try {
        const fetchFn = vi.fn().mockImplementation(() =>
          Promise.resolve(
            new Response(
              JSON.stringify({
                result: false,
                errors: [{ code: 96, message: "Concurrent task limit reached" }],
              }),
              { status: 200 },
            ),
          ),
        );

        const client = createWiroClient({
          apiKey: "k",
          apiSecret: "s",
          fetchFn,
        });

        const promise = client.generateText("always-96");
        const assertion = expect(promise).rejects.toMatchObject({
          name: "WiroError",
          code: "TASK_FAILED",
        });

        // 1 initial + 3 retries = 4 calls total (1200 + 2500 + 5000 + jitter)
        await vi.advanceTimersByTimeAsync(10_000);
        await assertion;
        expect(fetchFn).toHaveBeenCalledTimes(4);
      } finally {
        vi.useRealTimers();
      }
    });

    it("retries concurrent task limit message on /v1/Workflow/Run and respects AbortSignal during backoff", async () => {
      vi.useFakeTimers();
      try {
        const fetchFn = vi
          .fn()
          .mockResolvedValueOnce(
            new Response(
              JSON.stringify({
                result: false,
                errors: ["You reached concurrent task limit for this account"],
              }),
              { status: 200 },
            ),
          )
          .mockResolvedValueOnce(
            new Response(
              JSON.stringify({
                result: true,
                workflowtoken: "wf-tok-retry",
              }),
              { status: 200 },
            ),
          )
          .mockResolvedValueOnce(
            new Response(
              JSON.stringify({
                result: true,
                workflowrun: {
                  status: "completed",
                  failedNodeCount: 0,
                  contents: { output: {} },
                },
                workflowrunnodes: [],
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

        const wfPromise = client.runWorkflow("wf-slug", { a: 1 });
        await vi.advanceTimersByTimeAsync(1500);
        await expect(wfPromise).resolves.toEqual({});
        expect(fetchFn).toHaveBeenCalledTimes(3);

        // Now test AbortSignal during backoff sleep
        const abortFetch = vi.fn().mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              result: false,
              errors: [{ code: 96, message: "Concurrent task limit" }],
            }),
            { status: 200 },
          ),
        );
        const abortClient = createWiroClient({
          apiKey: "k",
          apiSecret: "s",
          fetchFn: abortFetch,
        });
        const ac = new AbortController();
        const abortedPromise = abortClient.runWorkflow(
          "wf-slug",
          {},
          { signal: ac.signal },
        );
        const abortedAssertion = expect(abortedPromise).rejects.toMatchObject({
          name: "WiroError",
          code: "TIMEOUT",
        });

        await flushMicrotasks();
        ac.abort();
        await abortedAssertion;
        expect(abortFetch).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
