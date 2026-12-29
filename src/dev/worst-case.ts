/**
 * Dev-only worst-case sessions for the `?data=` toggle: the longest and
 * strangest values the session schema accepts, plus the empty, one and huge
 * cases. Loaded only under `NODE_ENV === "development"`.
 */
import { METHODS, methodById } from "@/engine/catalog/index";
import { MAX_TEXT, type Answer, type AnswerFormat, type FormatKind } from "@/engine/formats";
import { FORMAT_KINDS } from "@/engine/formats";
import { questionsOfMethod } from "@/engine/questions";
import { SessionSchema, type AnsweredRound, type Idea, type Session } from "@/engine/session";

export const FIXTURE_NAMES = ["worst", "empty", "one", "huge"] as const;
export type FixtureName = (typeof FIXTURE_NAMES)[number];

/** Real-world strings that break layouts: no spaces, other scripts, RTL, emoji, markup. */
const WORST = [
  "bartholomew.fitzgerald@northwind-industries-holdings.example.com",
  "https://ntrs.nasa.gov/api/citations/20230008164/downloads/advanced-air-mobility-noise-assessment-rev3-final.pdf",
  "Rindfleischetikettierungsüberwachungsaufgabenübertragungsgesetz",
  "航空機の騒音を半分にする翼端の形状はあるのか、誰も測っていない",
  "هل يمكن لطائرة أن تهبط دون مدرج في جزيرة صغيرة؟",
  "🛩️👩‍🚀🏝️ drone delivery for islands where the ferry only runs on Tuesdays",
  "**not bold** <b>not a tag</b> &amp; | pipe | table |",
  "Q",
  "Aleksandra Wiśniewska-Kowalczyk said the landing gear is the part nobody wants to touch",
] as const;

const worst = (i: number): string => WORST[i % WORST.length]!;

const LONG_PARAGRAPH = "Maintenance crews at regional airfields describe the same three failures over and over. "
  .repeat(100)
  .slice(0, MAX_TEXT);

/** A wide PNG, so the photo block meets an extreme aspect ratio. */
function widePhoto(): string {
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 120;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#6b4a2f";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}

/** The longest plausible answer of `format`'s kind. */
function worstAnswer(format: AnswerFormat, image: string): Answer {
  switch (format.kind) {
    case "text":
      return { kind: "text", text: LONG_PARAGRAPH };
    case "fields":
      return { kind: "fields", values: Object.fromEntries(format.fields.map((f, i) => [f.id, worst(i)])) };
    case "list":
      return {
        kind: "list",
        sections: Object.fromEntries(format.sections.map((s) => [s.id, WORST.map((w) => w)])),
      };
    case "choice":
      return { kind: "choice", selected: [worst(1), worst(2)], custom: worst(0) };
    case "scale":
      return { kind: "scale", values: Object.fromEntries(format.statements.map((s) => [s.id, format.max])) };
    case "table": {
      const labels =
        format.rows.from === "fixed" ? [...format.rows.labels] : [worst(0), worst(2), worst(7), worst(3)];
      return {
        kind: "table",
        rows: labels.map((label, r) => ({
          label: format.rows.from === "open" ? null : label,
          cells: Object.fromEntries(
            format.columns.map((column, c) => [
              column.id,
              column.type === "choice"
                ? column.options[0]!
                : column.type === "scale"
                  ? String(column.max)
                  : worst(r + c),
            ]),
          ),
        })),
      };
    }
    case "rank":
      return { kind: "rank", order: [...WORST] };
    case "combine":
      return {
        kind: "combine",
        picks: Object.fromEntries(format.decks.map((d, i) => [d.id, worst(i)])),
        items: [worst(0), worst(2), worst(5)],
      };
    case "sketch":
      return {
        kind: "sketch",
        shape: format.shapes[0]!,
        strokes: [
          [
            [0, 0],
            [100, 100],
          ],
        ],
        caption: worst(1),
      };
    case "photos":
      return { kind: "photos", items: [{ caption: worst(2), image }, { caption: "" }] };
  }
}

/** One method per answer kind that has one, so history draws every block shape. */
function methodPerKind(): string[] {
  const ids = FORMAT_KINDS.flatMap((kind: FormatKind) => {
    const method = METHODS.find((m) => m.steps.some((s) => s.format.kind === kind));
    return method ? [method.id] : [];
  });
  return [...new Set(ids)];
}

function answeredRound(index: number, methodId: string, image: string): AnsweredRound {
  const method = methodById(methodId);
  const questions = questionsOfMethod(method);
  const question = questions[index % questions.length]!;
  const skipped = index % 7 === 6;
  return {
    id: `round-${index}`,
    methodId,
    questionId: question.id,
    stage: method.stage,
    question: `Last time you wrote ${worst(index)}. ${worst(index + 1)} Which part of that did you see yourself?`,
    suggestions: [],
    askedAt: "2026-12-28T12:00:00.000Z",
    answers: skipped ? {} : { [question.step.id]: worstAnswer(question.format, image) },
    skipped,
    assessment: {
      productive: [true, false, null][index % 3]!,
      reason: `${worst(index + 2)}: the answer names ${worst(index + 3)}`,
    },
  };
}

/** `rounds` answered rounds and `ideas` quotes, pending a method that ranks every captured idea. */
function build(rounds: number, ideas: number, prompt: string): Session {
  const image = widePhoto();
  const methodIds = methodPerKind();
  const history = Array.from({ length: rounds }, (_, i) =>
    answeredRound(i, methodIds[i % methodIds.length]!, image),
  );
  const quotes: Idea[] = Array.from({ length: ideas }, (_, i) => ({
    id: `idea-${i}`,
    roundId: history[i % history.length]!.id,
    quote: i % 11 === 3 ? LONG_PARAGRAPH.slice(0, 1_200) : `${worst(i)} (${i + 1})`,
  }));
  const pendingMethod = methodById(ideas > 0 ? "delayed-rerating" : methodIds[0]!);
  const last = history.at(-1);
  return SessionSchema.parse({
    version: 2,
    id: `fixture-${rounds}-${ideas}`,
    prompt,
    createdAt: "2026-12-28T12:00:00.000Z",
    stage: pendingMethod.stage,
    history,
    pending: {
      id: "pending",
      methodId: pendingMethod.id,
      questionId: questionsOfMethod(pendingMethod)[0]!.id,
      stage: pendingMethod.stage,
      question: rounds > 0 ? `${worst(1)}\n\n| Your words | Round |\n| --- | --- |\n| ${worst(2)} | 1 |` : worst(7),
      suggestions: rounds > 0 ? [worst(3), worst(4)] : [],
      askedAt: "2026-12-28T12:00:00.000Z",
    },
    ideas: quotes,
    pivots: last
      ? [
          {
            afterRoundId: last.id,
            trigger: "agent",
            reason: `${worst(0)} keeps coming back and ${worst(3)}`,
            fromMethodId: last.methodId,
            toMethodId: pendingMethod.id,
          },
        ]
      : [],
  });
}

/** The session for fixture `name`. Browser only (draws a photo on a canvas). */
export function fixtureSession(name: FixtureName): Session {
  switch (name) {
    case "worst":
      // A cut that lands inside an emoji drops its stray half.
      return build(12, 9, `${worst(2)} ${worst(1)} ${worst(3)} ${worst(5)} `.repeat(3).slice(0, 500).replace(/[\uD800-\uDBFF]$/, ""));
    case "empty":
      return build(0, 0, "Q");
    case "one":
      return build(1, 1, "Jo");
    case "huge":
      return build(400, 2_000, "Product idea for Aerospace");
  }
}
