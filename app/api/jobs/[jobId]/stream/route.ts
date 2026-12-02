import { NextRequest } from "next/server";
import { getKit, subscribeToKit } from "@/lib/store";
import type { StreamEventPayload } from "@/types/sales-kit";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await context.params;
  const currentKit = getKit(jobId);

  if (!currentKit) {
    return new Response(
      JSON.stringify({ error: "Satış kiti bulunamadı." }),
      {
        status: 404,
        headers: { "Content-Type": "application/json" },
      }
    );
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;

      const sendEvent = (event: StreamEventPayload) => {
        if (closed) return;
        try {
          const data = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
          controller.enqueue(encoder.encode(data));
        } catch {
          closed = true;
        }
      };

      // Send immediate snapshot so UI renders instantly with zero blank screen
      sendEvent({
        type: "snapshot",
        stage: currentKit.status,
        kit: currentKit,
        timestamp: new Date().toISOString(),
      });

      if (currentKit.status === "completed" || currentKit.status === "failed") {
        closed = true;
        controller.close();
        return;
      }

      const heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`: ping ${Date.now()}\n\n`));
        } catch {
          closed = true;
          clearInterval(heartbeat);
        }
      }, 15000);

      const unsubscribe = subscribeToKit(jobId, (payload) => {
        sendEvent(payload);
        if (payload.type === "completed" || payload.type === "failed") {
          closed = true;
          clearInterval(heartbeat);
          unsubscribe();
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      });

      request.signal.addEventListener("abort", () => {
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
