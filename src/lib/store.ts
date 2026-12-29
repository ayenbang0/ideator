/**
 * Session state: the brainstorm session lives in zustand, is saved to
 * IndexedDB (idb-keyval) after every change, and is validated on load.
 * Provider/model choices live in sessionStorage; API keys never enter here.
 *
 * Hydration never silently destroys a stored session: one that fails the
 * schema is moved to a backup key for inspection. A storage failure (some
 * browsers block IndexedDB) never rejects: it is reported in `storageError`
 * while the session stays usable in memory.
 */
import { create } from "zustand";
import { del as idbDel, get as idbGet, set as idbSet } from "idb-keyval";
import { z } from "zod";
import { PROVIDER_IDS, type ProviderId, type SigninProvider } from "@/engine/api";
import { SessionSchema, type Session } from "@/engine/session";

const SESSION_KEY = "ideator-session-v1";

/**
 * The IndexedDB key this page load reads and writes. In development,
 * `?data=<fixture>` swaps in a worst-case session under its own key, seeded
 * fresh on every load, so the real stored session is never touched.
 */
async function openSessionKey(): Promise<string> {
  if (process.env.NODE_ENV !== "development") return SESSION_KEY;
  const name = new URLSearchParams(window.location.search).get("data");
  if (name === null || name === "demo") return SESSION_KEY;
  // Dynamic on purpose: a static import would put the fixtures in the production bundle.
  const { FIXTURE_NAMES, fixtureSession } = await import("@/dev/worst-case");
  const fixture = FIXTURE_NAMES.find((candidate) => candidate === name);
  if (!fixture) throw new Error(`Unknown ?data= fixture: ${name}`);
  const key = `${SESSION_KEY}:${fixture}`;
  await idbSet(key, fixtureSession(fixture));
  return key;
}
const PREFS_KEY = "ideator-prefs-v1";

/** Where a stored session that fails validation is moved (never deleted). */
export const SESSION_BACKUP_KEY = "ideator-session-backup-v1";

const PrefsSchema = z.object({
  provider: z.enum(PROVIDER_IDS).or(z.literal("")),
  model: z.string(),
});
type Prefs = z.infer<typeof PrefsSchema>;

const DEFAULT_PREFS: Prefs = { provider: "", model: "" };

type BrainstormState = {
  session: Session | null;
  /** false until the IndexedDB lookup has finished (one lookup, on mount). */
  hydrated: boolean;
  /** Why the latest session load or save failed, or null while storage works. */
  storageError: string | null;
  provider: ProviderId | "";
  model: string;
  /** The sign-in provider the user is signed in to, or null when none. */
  signedInProvider: SigninProvider | null;
  hydrate: () => Promise<void>;
  setSession: (session: Session) => void;
  setProvider: (provider: ProviderId | "") => void;
  setModel: (model: string) => void;
  setSignedInProvider: (provider: SigninProvider | null) => void;
  clearSession: () => Promise<void>;
};

/**
 * Provider/model prefs from sessionStorage, validated against the schema.
 * Anything malformed (bad JSON, unknown provider, wrong types) falls back
 * to the defaults rather than trusting a cast.
 */
function loadPrefs(): Prefs {
  try {
    const raw = sessionStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = PrefsSchema.safeParse(JSON.parse(raw) as unknown);
    return parsed.success ? parsed.data : { ...DEFAULT_PREFS };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

/** Persist prefs to sessionStorage. */
function savePrefs(prefs: Prefs): void {
  sessionStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}

export const useBrainstormStore = create<BrainstormState>()((set, get) => {
  const prefs = typeof window === "undefined" ? { ...DEFAULT_PREFS } : loadPrefs();
  /** Run one storage operation; record whether it failed. Never rejects. */
  const persist = async (operation: () => Promise<void>): Promise<void> => {
    try {
      await operation();
      set({ storageError: null });
    } catch (err) {
      console.error(err);
      set({ storageError: err instanceof Error ? err.message : String(err) });
    }
  };
  /** Set by `hydrate`, before any write can happen. */
  let sessionKey = SESSION_KEY;
  return {
    session: null,
    hydrated: false,
    storageError: null,
    provider: prefs.provider,
    model: prefs.model,
    signedInProvider: null,
    hydrate: async () => {
      if (get().hydrated) return;
      await persist(async () => {
        sessionKey = await openSessionKey();
        const raw: unknown = await idbGet(sessionKey);
        const parsed = SessionSchema.safeParse(raw);
        set({ session: parsed.success ? parsed.data : null, hydrated: true });
        if (!parsed.success && raw !== undefined) {
          // Keep the unreadable value under the backup key instead of deleting
          // the user's only copy; then clear the main key so the next load is clean.
          await idbSet(SESSION_BACKUP_KEY, raw);
          await idbDel(sessionKey);
        }
      });
      set({ hydrated: true });
    },
    setSession: (session) => {
      set({ session });
      void persist(() => idbSet(sessionKey, session));
    },
    setProvider: (provider) => {
      // Re-choosing the current provider keeps the model: the model list is only
      // refetched when the provider changes, so clearing here would strand it empty.
      if (provider === get().provider) return;
      set({ provider, model: "" });
      savePrefs({ provider, model: "" });
    },
    setModel: (model) => {
      set({ model });
      savePrefs({ provider: get().provider, model });
    },
    setSignedInProvider: (provider) => set({ signedInProvider: provider }),
    clearSession: async () => {
      set({ session: null });
      await persist(() => idbDel(sessionKey));
    },
  };
});
