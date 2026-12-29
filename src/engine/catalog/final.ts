/**
 * The final write-up: the user's own statement of their finished idea.
 */
import type { Method } from "../method";
import { fields, step } from "./build";
import { FINAL_METHOD_ID } from "../method";

/** The final methods, in catalog order. */
export const FINAL: readonly Method[] = [
  {
    id: FINAL_METHOD_ID,
    stage: "final",
    title: "Write Up Your Idea",
    source: { pages: "p. 207", chapter: "Part IV · Sifting Takeaways" },
    purpose: "State your finished idea in your own words: what it is, who it is for, and why it matters.",
    lead: "Now write it up yourself — your idea, in your words.",
    steps: [
      step("write-up", "Write up your finished idea. Fill in every field you can; the first five are required.", fields([
        { id: "name", label: "Name", required: true },
        { id: "problem", label: "The problem", required: true },
        { id: "who-for", label: "Who it is for", required: true },
        { id: "how-it-works", label: "How it works", required: true },
        { id: "what-makes-it-new", label: "What makes it new", required: true },
        { id: "why-you-care", label: "Why you care", required: false },
        { id: "first-steps", label: "First steps", required: false },
        { id: "biggest-risk", label: "Biggest risk", required: false },
      ])),
    ],
    roles: ["gate"],
    stuckSignal: "Required fields are left as slogans or copied phrasing instead of your own statement of the idea.",
    repeatable: true,
  },
];
