import { afterEach, describe, expect, it, vi } from "vitest";
import type { TurnBody } from "@/engine/api";
import type { Session } from "@/engine/session";
import { restoreLocalAnswers, takeTurn, stripPhotoImages } from "./http-client";

function sessionWithPhoto(): Session {
  return {
    version: 2,
    id: "s1",
    prompt: "Product idea for Aerospace",
    createdAt: "2026-01-01T00:00:00.000Z",
    stage: "survey",
    history: [
      {
        id: "r1",
        methodId: "m1",
        questionId: "step1",
        stage: "survey",
        question: "Look",
        suggestions: [],
        askedAt: "2026-01-01T00:00:00.000Z",
        answers: {
          step1: {
            kind: "photos",
            items: [{ caption: "wing photo", image: "data:image/jpeg;base64,AAAA" }],
          },
        },
        skipped: false,
        assessment: null,
      },
      {
        id: "r1b",
        methodId: "m1",
        questionId: "step2",
        stage: "survey",
        question: "Describe it",
        suggestions: [],
        askedAt: "2026-01-01T00:00:30.000Z",
        answers: { step2: { kind: "text", text: "keep me" } },
        skipped: false,
        assessment: null,
      },
    ],
    pending: null,
    ideas: [],
    pivots: [],
  };
}

describe("stripPhotoImages", () => {
  // If this fails: photo image data would leak into /api/turn payloads.
  it("removes image data but keeps captions and other answers", () => {
    const stripped = stripPhotoImages(sessionWithPhoto());
    expect(stripped.history[0]!.answers.step1).toEqual({ kind: "photos", items: [{ caption: "wing photo" }] });
    expect(stripped.history[1]!.answers.step2).toEqual({ kind: "text", text: "keep me" });
  });

  // If this fails: stripping mutates the live session, losing stored photos.
  it("does not mutate the input session", () => {
    const session = sessionWithPhoto();
    stripPhotoImages(session);
    expect(session.history[0]!.answers.step1).toEqual({
      kind: "photos",
      items: [{ caption: "wing photo", image: "data:image/jpeg;base64,AAAA" }],
    });
  });
});

describe("restoreLocalAnswers", () => {
  // If this fails: the server echo (built from the stripped payload)
  // overwrites local answers and the user's photos vanish from the session.
  it("restores local answers by round id and keeps server-only rounds and fields", () => {
    const local = sessionWithPhoto();
    const server: Session = {
      ...stripPhotoImages(local),
      stage: "final",
      history: [
        {
          ...stripPhotoImages(local).history[0]!,
          assessment: { productive: true, reason: "moved" },
        },
        {
          id: "r2",
          methodId: "m2",
          questionId: "step1",
          stage: "final",
          question: "New",
          suggestions: [],
          askedAt: "2026-01-01T00:01:00.000Z",
          answers: { step1: { kind: "text", text: "server round" } },
          skipped: false,
          assessment: null,
        },
      ],
    };
    const restored = restoreLocalAnswers(server, local);
    expect(restored.history[0]!.answers.step1).toEqual({
      kind: "photos",
      items: [{ caption: "wing photo", image: "data:image/jpeg;base64,AAAA" }],
    });
    // Server-decided fields survive the restore.
    expect(restored.history[0]!.assessment).toEqual({ productive: true, reason: "moved" });
    expect(restored.stage).toBe("final");
    // A round only the server knows keeps the server's answers.
    expect(restored.history[1]!.answers.step1).toEqual({ kind: "text", text: "server round" });
  });
});

describe("takeTurn", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // If this fails: setSession(turn result) erases the local photos, because
  // the server echo only ever saw the stripped payload.
  it("strips photos from the payload but returns the local photos restored", async () => {
    const local = sessionWithPhoto();
    const serverEcho = stripPhotoImages(local);
    let sentBody: TurnBody | undefined;
    vi.stubGlobal(
      "sessionStorage",
      { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: unknown, init?: RequestInit) => {
        sentBody = JSON.parse(String(init?.body)) as TurnBody;
        return new Response(JSON.stringify({ session: serverEcho }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );
    const body: TurnBody = {
      session: local,
      provider: "scripted",
      model: "scripted",
      request: { type: "next" },
    };
    const result = await takeTurn(body);
    // The wire payload carried captions only — no image data left the browser.
    expect(sentBody?.session.history[0]!.answers.step1).toEqual({
      kind: "photos",
      items: [{ caption: "wing photo" }],
    });
    // The returned session (what setSession stores) has the photos back.
    expect(result.history[0]!.answers.step1).toEqual({
      kind: "photos",
      items: [{ caption: "wing photo", image: "data:image/jpeg;base64,AAAA" }],
    });
  });
});
