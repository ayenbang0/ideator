/**
 * Sign-in terminal: runs the provider's own CLI login in a real terminal
 * (@xterm/xterm) over the /api/signin routes. Keystrokes go to the CLI, in
 * the order typed; credentials are only ever written by the CLI itself.
 *
 * The CLI hides a sign-in code as it is typed, so once the link is shown a
 * plain field takes the code, where it can be seen, and sends it to the CLI.
 *
 * The CLI's sign-in link opens in a new tab of the user's browser. The tab is
 * opened blank inside the click and pointed at the link when it arrives, since
 * browsers block tabs opened later. A plain link stays as the fallback.
 *
 * A failed attempt can be retried: the attempt counter remounts the
 * terminal host (`key={attempt}`) and reopens the stream, instead of
 * stranding the user on a dead terminal.
 */
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import "@xterm/xterm/css/xterm.css";
import type { SigninEvent, SigninProvider } from "@/engine/api";
import { deleteSignin, fetchSigninStatus, sendSigninInput, startSignin } from "@/lib/http-client";
import { FieldLabel, inputClass, smallButtonClass } from "./ui";

type Props = {
  provider: SigninProvider;
  label: string;
  onSignedInChange: (signedIn: boolean) => void;
};

/** The server's event in one SSE frame, or null when the frame is not one. */
function parseSigninEvent(data: string): SigninEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data) as unknown;
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object") return null;
  if ("chunk" in parsed && typeof parsed.chunk === "string") return { chunk: parsed.chunk };
  if ("authorizeUrl" in parsed && typeof parsed.authorizeUrl === "string") {
    return { authorizeUrl: parsed.authorizeUrl };
  }
  if ("done" in parsed && parsed.done === true && "signedIn" in parsed && typeof parsed.signedIn === "boolean") {
    return { done: true, signedIn: parsed.signedIn };
  }
  return null;
}

/**
 * A blank tab that says what it is waiting for, or null when pop-ups are
 * blocked. Must be called from a user gesture.
 */
function openWaitingTab(label: string): Window | null {
  const tab = window.open("about:blank", "_blank");
  if (tab === null) return null;
  tab.opener = null;
  tab.document.title = `${label} sign-in`;
  tab.document.body.textContent = `Waiting for the ${label} sign-in link…`;
  return tab;
}

/**
 * The sign-in terminal for one provider.
 * @precondition the parent mounts it with `key={provider}`, so switching
 *   providers discards the previous provider's terminal and status.
 * @postcondition after a failed attempt the sign-in button is enabled again
 *   and starting it runs a fresh attempt in a fresh terminal.
 */
export function SigninTerminal({ provider, label, onSignedInChange }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [started, setStarted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [status, setStatus] = useState<string>("Checking sign-in status…");
  /** True until the first status answer, so it cannot overwrite a newer attempt's status. */
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [authorizeUrl, setAuthorizeUrl] = useState<string | null>(null);
  const [code, setCode] = useState("");
  /** Settles when the input sent so far has arrived. */
  const sentRef = useRef<Promise<unknown>>(Promise.resolve());
  /** The blank tab still waiting for its link. */
  const waitingTabRef = useRef<Window | null>(null);

  const closeWaitingTab = useCallback(() => {
    waitingTabRef.current?.close();
    waitingTabRef.current = null;
  }, []);

  useEffect(() => closeWaitingTab, [closeWaitingTab]);

  /**
   * Send `data` to the CLI after everything sent before it, so fast typing
   * cannot arrive out of order. Rejects when this send fails; a failure does
   * not block the sends after it.
   */
  const send = useCallback(
    (data: string) => {
      const sent = sentRef.current.then(
        () => sendSigninInput(provider, data),
        () => sendSigninInput(provider, data),
      );
      sentRef.current = sent;
      return sent;
    },
    [provider],
  );

  useEffect(() => {
    let cancelled = false;
    fetchSigninStatus(provider)
      .then((s) => {
        if (cancelled) return;
        setSignedIn(s.signedIn);
        onSignedInChange(s.signedIn);
        setStatus(s.signedIn ? `Signed in to ${label}.` : "Not signed in.");
      })
      .catch(() => {
        if (!cancelled) setStatus("Could not check sign-in status.");
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [provider, label, onSignedInChange]);

  useEffect(() => {
    if (!started || attempt === 0 || !hostRef.current) return;
    let source: EventSource | null = null;
    let disposeData: (() => void) | null = null;
    let cancelled = false;
    let terminal: { write: (data: string) => void; dispose: () => void; focus: () => void } | null = null;

    (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([
        import("@xterm/xterm"),
        import("@xterm/addon-fit"),
      ]);
      if (cancelled || !hostRef.current) return;
      const term = new Terminal({
        convertEol: true,
        disableStdin: false,
        fontSize: 13,
        theme: { background: "#10231a", foreground: "#e9ecdd", cursor: "#e7a13a" },
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(hostRef.current);
      fit.fit();
      // Ctrl+V would send ^V to the CLI; leave it to the browser so the sign-in code pastes.
      term.attachCustomKeyEventHandler((event) => !(event.ctrlKey && event.key.toLowerCase() === "v"));
      terminal = term;
      term.write(`Starting the official ${label} sign-in…\r\n`);
      const disposable = term.onData((data) => {
        void send(data).catch(() => {
          term.write("\r\n[sign-in input failed — try signing in again]\r\n");
        });
      });
      disposeData = () => disposable.dispose();
      term.focus();

      source = new EventSource(`/api/signin/${encodeURIComponent(provider)}/stream`);
      source.onmessage = (event) => {
        const evt = parseSigninEvent(String(event.data));
        if (evt === null) {
          term.write(String(event.data));
          return;
        }
        if ("chunk" in evt) {
          term.write(evt.chunk);
          return;
        }
        if ("authorizeUrl" in evt) {
          const tab = waitingTabRef.current;
          waitingTabRef.current = null;
          const opened = tab !== null && !tab.closed;
          if (opened) tab.location.replace(evt.authorizeUrl);
          setAuthorizeUrl(evt.authorizeUrl);
          setStatus(
            opened
              ? `Sign in on the ${label} page that just opened, then paste its code below.`
              : `Open the ${label} sign-in page with the link below, then paste its code below.`,
          );
          return;
        }
        closeWaitingTab();
        setAuthorizeUrl(null);
        const ok = evt.signedIn;
        term.write(ok ? `\r\nSigned in to ${label}.\r\n` : `\r\nSign-in did not complete.\r\n`);
        setSignedIn(ok);
        setFailed(!ok);
        onSignedInChange(ok);
        setStatus(ok ? `Signed in to ${label}.` : "Sign-in did not complete. You can try again.");
        source?.close();
      };
      source.onerror = () => {
        if (!cancelled) {
          closeWaitingTab();
          setAuthorizeUrl(null);
          setFailed(true);
          setStatus("Sign-in stream disconnected. You can try again.");
        }
      };
    })();

    return () => {
      cancelled = true;
      disposeData?.();
      source?.close();
      terminal?.dispose();
    };
  }, [started, attempt, provider, label, onSignedInChange, closeWaitingTab, send]);

  const submitCode = async () => {
    // A code copied across a line break still arrives whole.
    const clean = code.replace(/\s+/g, "");
    if (clean === "") return;
    setCode("");
    try {
      await send(clean);
      // Enter goes on its own: sent with the code, the CLI reads it as pasted text.
      await send("\r");
      setStatus(`Code sent to ${label}. Its answer shows in the window below.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Could not send the code.");
    }
  };

  const begin = async () => {
    closeWaitingTab();
    waitingTabRef.current = openWaitingTab(label);
    setAuthorizeUrl(null);
    setBusy(true);
    try {
      await startSignin(provider);
      setFailed(false);
      setAttempt((a) => a + 1);
      setStarted(true);
      setStatus(`Getting the ${label} sign-in link…`);
    } catch (err) {
      closeWaitingTab();
      setFailed(true);
      setStatus(err instanceof Error ? err.message : "Could not start sign-in.");
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setBusy(true);
    try {
      await deleteSignin(provider);
      closeWaitingTab();
      setAuthorizeUrl(null);
      setSignedIn(false);
      onSignedInChange(false);
      setStarted(false);
      setFailed(false);
      setStatus("Signed out.");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Could not sign out.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p role="status" className="text-sm text-muted">
        {status}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={checking || busy || (started && !failed)}
          onClick={() => void begin()}
          className={smallButtonClass}
          aria-label={`Sign in with ${label}`}
        >
          {signedIn
            ? `Sign in to ${label} again`
            : failed
              ? `Try signing in with ${label}`
              : `Sign in with ${label}`}
        </button>
        <button
          type="button"
          disabled={busy || !signedIn}
          onClick={() => void signOut()}
          className={smallButtonClass}
          aria-label={`Sign out of ${label}`}
        >
          Sign out
        </button>
      </div>
      {authorizeUrl !== null && (
        <a
          href={authorizeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="enter-item self-start text-sm text-accent underline focus-visible:outline-2 focus-visible:outline-accent"
        >
          Open the {label} sign-in page
        </a>
      )}
      {authorizeUrl !== null && (
        <form
          className="enter-item flex flex-col gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            void submitCode();
          }}
        >
          <FieldLabel htmlFor="signin-code">Sign-in code</FieldLabel>
          <div className="flex min-w-0 flex-wrap gap-2">
            <input
              id="signin-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              className={`${inputClass} flex-1`}
            />
            <button type="submit" disabled={code.trim() === ""} className={smallButtonClass}>
              Send code
            </button>
          </div>
        </form>
      )}
      {started && (
        <div
          key={attempt}
          ref={hostRef}
          data-testid="signin-terminal"
          aria-label={`${label} sign-in terminal`}
          className="enter-item on-canopy h-64 w-full min-w-0 overflow-hidden rounded-[4px] border border-border bg-canopy p-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent"
        />
      )}
      {started && (
        <p className="text-xs text-muted">
          This is {label}&apos;s own sign-in program. It hides a code typed into it, so use the field above; other
          prompts can be answered here. Nothing you type is stored by this site.
        </p>
      )}
    </div>
  );
}
