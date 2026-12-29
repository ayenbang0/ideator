import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSession } from "@/engine/transitions";

const idb = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  failGet: false,
  failWrite: false,
}));

vi.mock("idb-keyval", () => ({
  get: async (key: string) => {
    if (idb.failGet) throw new Error("idb unavailable");
    return idb.store.get(key);
  },
  set: async (key: string, value: unknown) => {
    if (idb.failWrite) throw new Error("idb write blocked");
    idb.store.set(key, value);
  },
  del: async (key: string) => {
    if (idb.failWrite) throw new Error("idb write blocked");
    idb.store.delete(key);
  },
}));

const SESSION_KEY = "ideator-session-v1";

/** A fresh store module (no cached singleton state between tests). */
async function freshStore() {
  vi.resetModules();
  return import("./store");
}

describe("store setProvider", () => {
  // If this fails: re-selecting the current provider blanks the model, nothing
  // refetches it, and "Start brainstorming" stays disabled.
  it("keeps the model when the same provider is chosen again", async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    const { useBrainstormStore } = await freshStore();
    useBrainstormStore.getState().setProvider("scripted");
    useBrainstormStore.getState().setModel("scripted");

    useBrainstormStore.getState().setProvider("scripted");

    expect(useBrainstormStore.getState().model).toBe("scripted");
    vi.unstubAllGlobals();
  });
});

describe("store hydrate", () => {
  beforeEach(() => {
    idb.store.clear();
    idb.failGet = false;
    idb.failWrite = false;
  });

  // If this fails: a stored session from an older schema is deleted on load
  // and the user's only copy is destroyed instead of preserved for recovery.
  it("moves a schema-invalid stored session to the backup key instead of deleting it", async () => {
    const { useBrainstormStore, SESSION_BACKUP_KEY } = await freshStore();
    const invalid = { version: 99, junk: true };
    idb.store.set(SESSION_KEY, invalid);

    await useBrainstormStore.getState().hydrate();

    const state = useBrainstormStore.getState();
    expect(state.hydrated).toBe(true);
    expect(state.session).toBeNull();
    expect(state.storageError).toBeNull();
    expect(idb.store.get(SESSION_BACKUP_KEY)).toEqual(invalid);
    expect(idb.store.has(SESSION_KEY)).toBe(false);
  });

  // If this fails: a version-1 session left over from before the one-question
  // change is loaded (and crashes the new UI) or destroyed, instead of being
  // set aside under the backup key for recovery.
  it("moves a stored version-1 session to the backup key instead of loading or destroying it", async () => {
    const { useBrainstormStore, SESSION_BACKUP_KEY } = await freshStore();
    const v1 = {
      version: 1,
      id: "old-session",
      prompt: "Product idea for Aerospace",
      createdAt: "2026-01-01T00:00:00.000Z",
      stage: "survey",
      history: [
        {
          id: "r1",
          methodId: "some-method",
          stage: "survey",
          lead: "Look",
          askedAt: "2026-01-01T00:00:00.000Z",
          answers: { step1: { kind: "text", text: "old answers" } },
          skipped: false,
          assessment: null,
        },
      ],
      pending: null,
      ideas: [],
      pivots: [],
    };
    idb.store.set(SESSION_KEY, v1);

    await useBrainstormStore.getState().hydrate();

    const state = useBrainstormStore.getState();
    expect(state.hydrated).toBe(true);
    expect(state.session).toBeNull();
    expect(idb.store.get(SESSION_BACKUP_KEY)).toEqual(v1);
    expect(idb.store.has(SESSION_KEY)).toBe(false);
  });

  // If this fails: an IndexedDB read failure leaves the app stuck on the
  // loading screen forever (hydrated never set) with no surfaced error.
  it("still sets hydrated and surfaces storageError when the IndexedDB read rejects", async () => {
    const { useBrainstormStore } = await freshStore();
    idb.failGet = true;

    await useBrainstormStore.getState().hydrate();

    const state = useBrainstormStore.getState();
    expect(state.hydrated).toBe(true);
    expect(state.session).toBeNull();
    expect(state.storageError).toContain("idb unavailable");
  });

  // If this fails: a browser that blocks IndexedDB writes loses the whole
  // brainstorm on reload without ever telling the user it was not saved.
  it("reports a rejected save in storageError and keeps the session in memory", async () => {
    const { useBrainstormStore } = await freshStore();
    idb.failWrite = true;
    const session = createSession("Product idea for Aerospace", { now: new Date(0), id: "session-1" });

    useBrainstormStore.getState().setSession(session);

    await vi.waitFor(() => expect(useBrainstormStore.getState().storageError).toContain("idb write blocked"));
    expect(useBrainstormStore.getState().session).toBe(session);
  });

  // If this fails: "Start over" rejects when IndexedDB is blocked and the
  // failure goes unhandled.
  it("resolves clearSession and reports the failure when the delete rejects", async () => {
    const { useBrainstormStore } = await freshStore();
    idb.failWrite = true;

    await useBrainstormStore.getState().clearSession();

    expect(useBrainstormStore.getState().storageError).toContain("idb write blocked");
  });
});
