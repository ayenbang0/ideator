/** The one registry of sign-in CLIs, keyed by provider id. */
import type { SigninProvider } from "@/engine/api";
import type { SigninCli } from "../cli";
import { antigravityCli } from "./antigravity";
import { claudeCodeCli } from "./claude-code";

/** Every sign-in CLI the server can drive, by provider id. */
export const SIGNIN_CLIS: Record<SigninProvider, SigninCli> = {
  "claude-code": claudeCodeCli,
  antigravity: antigravityCli,
};
