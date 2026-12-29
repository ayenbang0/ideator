/**
 * The sign-in SSE stream: replay the login terminal's retained buffer, fan
 * out live chunks as {@link SigninEvent}s, announce the CLI's sign-in link,
 * and finish with the signed-in verdict from `checkSignedIn`. Disconnecting
 * never kills the terminal.
 */
import type { SigninEvent } from "@/engine/api";
import type { LoginTerminal } from "../pty";
import { findAuthorizeUrl } from "./authorize-url";

const encoder = new TextEncoder();

/** Encode one {@link SigninEvent} as an SSE `data:` frame. */
function sse(event: SigninEvent): Uint8Array {
  return encoder.encode(`data: ${JSON.stringify(event)}\n\n`);
}

/**
 * Build the SSE response for an already-started login terminal.
 * The terminal's buffer is replayed first; when it has already exited the
 * stream finishes immediately after the replay. While the terminal runs, the
 * sign-in link is sent once, as soon as it is complete; an exited terminal's
 * link is stale and never sent. `checkSignedIn` is asked once, at the end,
 * and its failure reads as not signed in.
 * @param req the stream request; its abort closes this stream only.
 * @param terminal a retained terminal (see `attachSignin`); never spawned here.
 * @param authorizeHosts exact hosts a sign-in link may point at.
 * @param checkSignedIn resolves whether the CLI now reports a signed-in user.
 */
export function signinEventStream(
  req: Request,
  terminal: LoginTerminal,
  authorizeHosts: readonly string[],
  checkSignedIn: () => Promise<boolean>,
): Response {
  let unsubscribe: (() => void) | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (event: SigninEvent): void => {
        if (closed) return;
        try {
          controller.enqueue(sse(event));
        } catch {
          closed = true;
        }
      };
      const finish = async (): Promise<void> => {
        if (closed) return;
        let signedIn = false;
        try {
          signedIn = await checkSignedIn();
        } catch {
          signedIn = false;
        }
        send({ done: true, signedIn });
        closed = true;
        try {
          controller.close();
        } catch {
          // Already closed by the client.
        }
      };
      let announced = false;
      // Searches the whole buffer: the link can arrive split across chunks.
      const announce = (): void => {
        if (announced) return;
        const authorizeUrl = findAuthorizeUrl(terminal.buffer, authorizeHosts);
        if (authorizeUrl === null) return;
        announced = true;
        send({ authorizeUrl });
      };
      if (terminal.buffer) send({ chunk: terminal.buffer });
      if (terminal.isExited) {
        void finish();
        return;
      }
      announce();
      unsubscribe = terminal.subscribe((chunk) => {
        send({ chunk });
        announce();
      });
      void terminal.exited.then(() => {
        unsubscribe?.();
        void finish();
      });
      req.signal.addEventListener(
        "abort",
        () => {
          unsubscribe?.();
          closed = true;
          try {
            controller.close();
          } catch {
            // Already closed.
          }
        },
        { once: true },
      );
    },
    cancel() {
      unsubscribe?.();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
