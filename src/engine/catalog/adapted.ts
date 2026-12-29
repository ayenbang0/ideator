/**
 * Methods adapted from outside the book. Their `source.pages` says so
 * plainly instead of giving book page numbers, and the chapter names the
 * adaptation source: the Alien Space of Science combination move and the
 * grill-me interview loop.
 */
import { ALIEN_METHOD_ID, GRILL_METHOD_ID } from "../method";
import type { Method } from "../method";
import { step, text } from "./build";

/** The adapted methods, in catalog order (alien-space, then grill-me). */
export const ADAPTED: readonly Method[] = [
  {
    id: ALIEN_METHOD_ID,
    stage: "dig",
    title: "Alien Space: Combine Two Far-apart Ideas",
    source: { pages: "Not in the book", chapter: "Adapted method · Alien Space of Science" },
    purpose:
      "Set two of your own captured ideas that were formed far apart side by side, and say what a coherent combination of them would look like.",
    lead: "Here are two of your own ideas from far apart. What would a coherent combination of them look like?",
    steps: [
      step(
        "combination",
        "What would a coherent combination of the two ideas in the opening line look like, in your own words?",
        text({ multiline: true }),
        {
          help: "Coherent means the two genuinely belong together. You supply the combination; nothing here suggests one.",
        },
      ),
      step(
        "pull-and-give",
        "Where do the two pull against each other, and what would have to give for them to belong together?",
        text({ multiline: true }),
      ),
    ],
    roles: ["unstuck"],
    stuckSignal:
      "You combine only ideas from the same round, method or wording, so nothing cognitively far apart ever meets.",
    repeatable: true,
    minIdeas: 2,
  },
  {
    id: GRILL_METHOD_ID,
    stage: "sift",
    title: "Grill Me: Decisions Still Open",
    source: { pages: "Not in the book", chapter: "Adapted method · grill-me" },
    purpose:
      "Be interviewed in rounds about the decisions your idea leaves unsettled, until no open decision remains or the rounds run out.",
    lead: "Answer the decisions still open, one by one.",
    steps: [
      step(
        "decisions",
        "Answer each question in the opening line, in your own words, one answer per question in order.",
        text({ multiline: true }),
        {
          help: "Commit to a decision for each question. Facts you could look up are not asked; decisions are yours.",
        },
      ),
    ],
    roles: ["gate"],
    stuckSignal:
      "You settle for vague agreement while decisions about scope, audience or first steps stay unmade.",
    repeatable: false,
  },
];
