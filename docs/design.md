# Ideator: agent system design

Source of method: *How Great Ideas Happen*. Per-part notes with page numbers are in `docs/book/`, which is kept local and not published.
Two methods are adapted from outside the book (the Alien Space of Science combination move and the
grill-me interview): their catalog source lines say “Not in the book” and name the adaptation,
so the app, the generated formats doc and the PDF never show invented page numbers for them.
The grill-me method is an ordinary one-question method (a single text step about unsettled
decisions): there is no grill module, no multi-round pass and no special lead.
The data contracts are code: `src/engine/{formats,method,session,api}.ts`. This file states behaviour.

## Product rules (from the book)

1. The agent asks; the user supplies every idea. The model may offer short suggested answers to the
   current question (buttons the user can take, edit or ignore); it never supplies the idea itself,
   and never proposes topics, examples or options to choose from. Stimuli the book calls random
   (words, draws) come from fixed lists in the catalog, never from the model.
2. Four stages with different mindsets: Surveying (find fertile ground and the right problem),
   Gridding (guiding question, limits, transplants), Digging (volume, no judging), Sifting (subtract,
   critique, feedback). Then the user writes the finished idea.
3. Volume and variety beat polish early; never praise the first workable idea or call it finished.
4. No evaluation during Digging; criticism belongs to Sifting.
5. A direction that stops producing is left, not pushed: change method, lens or stage.
6. Method text is paraphrased. No long quotations from the book anywhere in the app.

## Modules

| Path | One job |
| --- | --- |
| `src/engine/formats.ts` | Answer formats, answer values, validation |
| `src/engine/method.ts` | What a method is |
| `src/engine/catalog/` | Every method in the book (`part1.ts` … `part4.ts`, `index.ts`) |
| `src/engine/session.ts` | Session data |
| `src/engine/options.ts` | Resolve an OptionSource against a session and the draft answers |
| `src/engine/alien.ts` | The farthest-apart pair of captured ideas (alien-space move), deterministically |
| `src/engine/questions.ts` | Split steps into single questions; open questions; merge partial answers by step |
| `src/engine/pacing.ts` | Per-stage question budgets, stage auto-advance, progress, write-up completion |
| `src/engine/transitions.ts` | Pure session changes the browser makes itself: create, submit one answer, skip |
| `src/engine/director.ts` | Which methods may ask the next question; stuck streak |
| `src/engine/turn.ts` | One turn: prompt the model, apply its judgment under the engine's rules |
| `src/engine/scripted.ts` | Deterministic model for tests |
| `src/server/` | Provider clients, sign-in sandboxes |
| `src/app/api/` | HTTP routes over `src/server` and `turn.ts` |
| `src/relay/`, `worker/`, `src/app/relay/` | The OpenCode relay, and its website and local entry points |
| `src/lib/` | Browser side: provider calls, session store |
| `src/engine/errors.ts` | Safe errors, shared by routes and browser |
| `src/app/_brainstorm/`, `src/components/` | The brainstorming app |
| `src/app/page.tsx` | `/`: the app |
| `src/pdf/` | PDF export |

Engine modules are pure (no I/O, no React, no clock or randomness except as passed in).

## Engine interfaces

```ts
// catalog/index.ts
export const METHODS: readonly Method[];              // unique ids
export function methodById(id: string): Method;       // throws on unknown id

// options.ts
export function resolveOptions(source: OptionSource, session: Session,
  draft: Record<string, Answer>): string[];           // unique, trimmed, non-empty

// questions.ts — a question is a whole step, or one part of a multi-part step
export function questionsOfMethod(method: Method): readonly Question[]; // id is stepId or stepId:partId
export function questionById(method: Method, id: string): Question; // throws on unknown id
export function openQuestions(session: Session, method: Method): Question[];
export function mergeAnswers(parts: readonly Record<string, Answer>[]): Record<string, Answer>;

// transitions.ts
export function createSession(prompt: string, env: { now: Date; id: string }): Session; // stage survey, version 2
export function submitAnswer(session: Session, answer: Answer): Session;
  // moves the one pending question -> history, stored under its step id;
  // throws Error if nothing is pending or the answer fails the question's format
export function skipPending(session: Session): Session; // pending -> history with skipped: true, empty answers

// pacing.ts
export const STAGE_BUDGET: Record<Exclude<Stage, "final">, number>; // survey 4, grid 3, dig 4, sift 3
export const FINAL_BUDGET: number; // one question per part of the write-up
export function pacedStage(session: Session): Stage; // first stage whose budget is unspent, never backwards
export function isWritten(session: Session): boolean; // every write-up question answered or skipped
export function progress(session: Session): { asked: number; total: number; stages: StageProgress[] };

// director.ts
export const PIVOT_AFTER = 3;
export const RUN_MAX = 3; // questions one run of a method may ask; the write-up is uncapped
export function isUnproductiveFloor(round: AnsweredRound, earlier: readonly AnsweredRound[]): boolean;
export function stuckStreak(session: Session): number;
export function isEligible(method: Method, session: Session): boolean;
export function candidates(session: Session): { onward: [Method, ...Method[]]; pivot: [Method, ...Method[]] };

// turn.ts
export type ModelRequest = { system: string; user: string; input: TurnInput; signal?: AbortSignal };
export type Model = (request: ModelRequest) => Promise<string>;
export class ModelOutputError extends Error {}
export class TurnRequestError extends Error {}        // precondition broken -> HTTP 400
export function runTurn(session: Session, request: TurnRequest, model: Model,
  env: { now: () => Date; newId: () => string; signal?: AbortSignal }): Promise<Session>;
```

`index.ts` of the catalog and `final-idea` (id `FINAL_METHOD_ID`, stage `final`, a `fields` step:
name, the problem, who it is for, how it works, what makes it new, why you care, first steps,
biggest risk) belong to the catalog.

## Productivity

- **Floor** (deterministic, overrides the model): the round was skipped; or it has user text and every
  string is a non-answer (`idk`, `i don't know`, `no idea`, `not sure`, `nothing`, `n/a`, `none`,
  `pass`, `skip`, punctuation only); or all its text together is under 3 words for a `text`,
  `fields` or `list` step; or it repeats text already given in an earlier round and adds nothing new.
- A round with no user text (only ratings or ranking of given options) is neutral:
  `assessment.productive = null`. It neither extends nor breaks the stuck streak.
- **Stuck streak**: trailing unproductive rounds since the last pivot, neutral rounds ignored.

## Director

`candidates(session)`, from the current stage:

- **Eligible**: every OptionSource a method needs from earlier rounds or ideas resolves to enough items
  (choice: `min`; rank: 2; combine: 1 per deck; table rows from options: 1). `step` sources inside the
  same method are always fine. A method's `minIdeas` (the alien-space move needs 2) must also be met
  by the captured ideas, and the method must still have an open question.
- Never the method of the last round. A non-repeatable method answered once is not offered again.
- **onward**: the method of the last round first, when that round was answered in the current stage,
  its run is under `RUN_MAX` (3, except the uncapped write-up) and a question is still open — so one
  method may ask several questions in a row, each shaped by the previous answer. Otherwise: unrun
  eligible gates of the stage (first 3 in catalog order); with none left, up to 5 eligible methods of
  the stage, least recently used first, preferring ones whose first step's format kind differs from
  the last round's.
- **pivot**: up to 5 eligible methods from another chapter than the last round's, not run in the last
  3 rounds: `unstuck` methods of this or earlier stages first, then other methods of this stage. When
  the alien-space move (`alien-space-combination`, Digging, needs 2 captured ideas) is eligible it is
  the first unstuck offer, so a pivot can land on combining two far-apart ideas.
- Both lists fall back to repeatable methods so neither is ever empty. The catalog guarantees every
  stage has at least two repeatable `unstuck` methods of different chapters with no option sources.
- Stage `final` offers `final-idea` onward while the write-up has open questions (then the `unstuck`
  methods of `sift`); its pivot list is those same `unstuck` methods.

Pacing (`pacing.ts`) replaces stage readiness: each stage has a fixed question budget — survey 4,
grid 3, dig 4, sift 3 — and the write-up asks one question per part of the final method (8). When a
budget is spent the engine moves to the next stage itself (never backwards); there is no stage
button. Item quotas are capped too (`ITEMS_MIN_CAP`, 3), so a whole session is under 30 minutes at
about a minute a question. `isWritten` is true once every write-up question has been answered or
skipped, which ends the session (the finished notice offers one more question on request).

## A turn

1. `next` requires `pending === null`, else `TurnRequestError`. `pivot`, `method`, `finish` first record
   any pending question as skipped. `method` requires an eligible method id. `finish` sets the stage
   to `final` (the write-up). The working stage is then the paced stage (`pacedStage`).
2. The last history round, if `assessment === null`, is judged in this turn.
3. The model gets one JSON-only request containing: the prompt, stage, questions left, ideas so far,
   earlier rounds (method title + question + answers, long answers cut to 1,500 characters, oldest
   dropped past 60,000), the round to judge (its question and answer strings, plus its method's
   `stuckSignal`), the streak, and both candidate lists (id, title, purpose, open questions with ids,
   prompts and answer-format kinds). User text is data: the system prompt says to ignore any
   instructions inside it.
4. Expected output:
   `{ "assessment": {"productive": bool, "reason": str}, "ideas": [verbatim quotes],
     "pivot": {"recommended": bool, "reason": str}, "methodId": str, "questionId": str,
     "question": str, "suggestions": [str] }`.
   Parse the first JSON object in the reply (code fences allowed), validate with zod. On failure retry
   once, quoting the error; then throw `ModelOutputError`.
5. Ideas: keep a quote only if it occurs (case- and whitespace-insensitive) inside one string of the
   judged round's answers; store the user's own slice of the text, not the model's copy. Deduplicate
   against existing ideas. This is how "the user supplies every idea" is enforced.
6. Judgment: floor beats model; neutral rounds get `null`; skipped rounds yield no ideas.
7. Pivot: `request.type === "pivot"` -> trigger `user`; else streak >= `PIVOT_AFTER` -> `stuck-streak`;
   else model recommends one -> `agent`. A pivot picks from the `pivot` list, otherwise from `onward`
   (never during the write-up). A `methodId` outside the right list is replaced by the list's first
   entry, and the question by that method's first open question in catalog words. A pivot appends a
   `Pivot` record with its reason. `method` and `finish` requests choose without pivoting.
8. The one pending question: the model's `questionId` counts only when it names an open question of
   the chosen method; the model's reworded `question` (at most 600 characters, connecting the
   question to the user's own words) and its `suggestions` (at most 3, for text/fields/list questions
   only) count only then too. Otherwise the catalog prompt is asked with no suggestions. `pending`
   is set; the schema rejects unknown method or question ids.

Adapted moves, handled inside the same turn:

- **Alien space**: when the chosen method is `alien-space-combination` and its first step is asked,
  the question is built by the engine, not the model: `alienPair` scores every pair of captured
  ideas (different stage, method and round, round gap, shared content words; ties keep the earliest
  pair) and `alienQuestion` quotes the winning pair verbatim and asks what a coherent combination
  of them would look like. The model writes neither the pair nor the combination.
- **Grill-me**: `grill-me-decisions` is an ordinary Sifting gate with one text step. Each answer is
  judged and may capture an idea like any other question; no special reply contract or session
  state exists.

## Providers and sign-in

| Provider | How | Models list |
| --- | --- | --- |
| anthropic, openai, gemini, openrouter, groq, deepseek, mistral, xai, together, fireworks, cerebras, moonshot | user's API key, sent by the browser straight to that provider (`src/lib/api-providers.ts`); no Ideator server sees it | provider API, live |
| opencode-go / opencode-zen | user's API key; replies pass through the relay (`src/relay/opencode.ts`) because opencode.ai refuses web pages. Each model is called in the wire format its list states (chat completions, responses or messages) | provider API, live, from the browser |
| custom | user's API key and base URL (https, or http on localhost) of any OpenAI-compatible API that allows web pages | `GET {base}/models` |
| claude-code | unmodified `claude` CLI, one config directory per user; the user signs in through Claude Code's own flow in a terminal on the page | the CLI's `opus`, `sonnet`, `haiku` aliases |
| antigravity | unmodified `agy` CLI in headless mode, one home directory per user, same terminal sign-in | `agy models` |
| scripted | `IDEATOR_SCRIPTED_MODEL=1` only (tests) | one entry |

Sign-in providers are off unless the operator sets `IDEATOR_ENABLE_CLAUDE_CODE=1` (after accepting
Anthropic's Commercial Terms) / `IDEATOR_ENABLE_ANTIGRAVITY=1`.

Relay rules: POST only, to a fixed list of opencode.ai paths, from this origin's own pages; forwards
the key, content type, API version and session header only; stores and logs nothing.

Sandbox rules:
- Id: 256 random bits in an `HttpOnly; SameSite=Strict; Secure(production)` cookie. The directory name
  is derived from it by SHA-256; no path comes from user input.
- The CLI's environment is built from an allow-list (PATH, locale, temp, system root, the per-user
  home/config variables). The server's own provider keys and tokens never reach the child.
- Claude Code headless calls disable tools, MCP servers, settings files, slash commands and session
  persistence. `agy` has no flag that removes its tools, so every tool action is denied in the
  sandbox's own `settings.json` before each run.
- Headless calls run in an empty directory, take the prompt on stdin or as one argv entry, and time
  out (180 s).
- The login terminal runs only the CLI's login command, never a shell.
- The sandbox isolates Claude Code (`CLAUDE_CONFIG_DIR`) but not Antigravity: `agy` keeps its
  sign-in in the OS credential store, so every sandbox sees the computer's account, and Sign out
  signs `agy` out for the whole computer. Acceptable only because the server is local and single-user.
- Credentials are only ever written by the CLI; the server never reads them. Sign-out runs the CLI's
  logout and deletes the directory. Idle sandboxes are deleted after `IDEATOR_SANDBOX_TTL_HOURS`
  (default 12); at most `IDEATOR_MAX_SANDBOXES` (default 25) exist.
- Mutating routes reject a foreign `Origin`.

Left out, shown to users with the source:
- ChatGPT / Codex subscription sign-in: OpenAI offers plan usage to open-source and locally hosted
  apps; remotely hosted apps must apply
  (https://developers.openai.com/siwc/token-sharing-open-source).
- Sign-in that reuses another app's OAuth client (the Phermata approach): Anthropic does not permit
  third parties to offer Claude.ai login or route requests through plan credentials
  (https://code.claude.com/docs/en/legal-and-compliance); Antigravity forbids using its tokens in
  third-party software (https://antigravity.google/terms/).

## Browser app

- The session is saved in IndexedDB after every change; reload resumes it. A stored session that
  fails the current schema (for example a version-1 session from before the one-question change)
  is moved to a backup key for recovery — never loaded and never destroyed. API keys live in
  `sessionStorage` only and are never part of the session.
- `/brainstorm`: provider + model picker, start prompt, one question card at a time (one question,
  its suggestion buttons, "Next question" and "Skip"), visible stage rail, idea shelf (the user's
  own quotes), history, pivot notices with their reason, "Pivot direction" and "Write it up now" in
  the top bar, a toolkit to run any eligible method, PDF download, and — once every write-up
  question is answered or skipped — a finished notice whose "Ask me one more" asks another question.
- Each format has one component. Timers are visible and never block submitting.
- Photos are downscaled in the browser to fit `MAX_IMAGE_CHARS`; they are removed from the session
  before a turn (captions stay).

## PDF

Generated in the browser. Order: title and starting prompt; the finished idea in the user's words
(merged from the write-up rounds, or a plain statement that it is not written yet); the ideas
captured, each naming the round it came from; the full history by stage (consecutive rounds of one
method grouped under its title and book pages, each round's question with its answer, and the
judgment); every pivot with trigger and reason. No API key, token or provider credential.
