/** The static site's only screen: the commands that start Ideator on your own computer. */
"use client";

import { useState } from "react";
import { Logo } from "@/components/Logo";
import { PrimaryButton } from "@/components/ui";

const COMMANDS = ["git clone https://github.com/ayenbang0/ideator.git", "cd ideator", "node start.mjs"].join("\n");

const LABELS = {
  idle: "Copy commands",
  copied: "Copied",
  failed: "Copy refused: select the text above",
} as const;

/**
 * @postcondition the button reads "Copied" after a successful copy, or says to
 *   select the commands by hand when the clipboard is refused.
 */
export function RunLocally() {
  const [state, setState] = useState<keyof typeof LABELS>("idle");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(COMMANDS);
      setState("copied");
    } catch {
      setState("failed");
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl min-w-0 flex-col justify-center gap-6 px-4 py-10 sm:px-6">
      <Logo className="mb-4 h-12 self-start sm:h-14" />
      <div className="enter-title">
        <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">Run Ideator on your computer</h1>
        <p className="mt-3 max-w-prose text-lg text-muted">
          It asks, you answer, and every idea stays yours. It runs locally with your own account or API key. You need
          Node.js 22 or newer and git.
        </p>
      </div>
      <pre className="enter-rise overflow-x-auto rounded-[4px] bg-canopy p-4 text-sm text-canopy-fg">
        <code>{COMMANDS}</code>
      </pre>
      <div className="enter-rise">
        <PrimaryButton onClick={() => void copy()}>{LABELS[state]}</PrimaryButton>
      </div>
    </main>
  );
}
