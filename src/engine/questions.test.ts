import { describe, expect, it } from "vitest";
import { ITEMS_MIN_CAP, currentRun, mergeAnswers, openQuestions, questionById, questionsOfMethod } from "./questions";
import type { Answer } from "./formats";
import type { Method } from "./method";
import type { AnsweredRound, Session } from "./session";

function method(overrides: Partial<Method> = {}): Method {
  return {
    id: "m-fields",
    stage: "survey",
    title: "Fields method",
    source: { pages: "p. 1", chapter: "Ch1" },
    purpose: "Ask",
    steps: [
      {
        id: "card",
        prompt: "Describe it",
        format: {
          kind: "fields",
          fields: [
            { id: "name", label: "Name", required: true },
            { id: "why", label: "Why it matters", required: true },
            { id: "risk", label: "Risk", required: false },
          ],
        },
      },
    ],
    roles: [],
    stuckSignal: "vague",
    repeatable: false,
    ...overrides,
  };
}

const listMethod = (repeatable: boolean): Method =>
  method({
    id: "m-list",
    repeatable,
    steps: [
      {
        id: "lists",
        prompt: "List them",
        format: {
          kind: "list",
          sections: [
            { id: "likes", label: "Likes", min: 20 },
            { id: "dislikes", label: "Dislikes", min: 1 },
          ],
        },
      },
      {
        id: "pick",
        prompt: "Pick from likes",
        format: { kind: "choice", options: { from: "step", stepId: "lists" }, min: 2, max: 3, allowCustom: false },
      },
    ],
  });

let counter = 0;
function round(methodId: string, questionId: string, answers: AnsweredRound["answers"], skipped = false): AnsweredRound {
  counter++;
  return {
    id: `r${counter}`,
    methodId,
    questionId,
    stage: "survey",
    question: "Q?",
    suggestions: [],
    askedAt: "2026-01-01T00:00:00.000Z",
    answers,
    skipped,
    assessment: null,
  };
}

function session(overrides: Partial<Session> = {}): Session {
  return {
    version: 2,
    id: "s1",
    prompt: "Aerospace toys",
    createdAt: "2026-01-01T00:00:00.000Z",
    stage: "survey",
    history: [],
    pending: null,
    ideas: [],
    pivots: [],
    ...overrides,
  };
}

const fieldsAnswer = (values: Record<string, string>): Answer => ({ kind: "fields", values });
const listAnswer = (sections: Record<string, string[]>): Answer => ({ kind: "list", sections });

describe("questionsOfMethod splitting", () => {
  // If this fails: a multi-field step must become one question per field (id stepId:fieldId), each with only that field.
  it("splits a multi-field step into one question per field", () => {
    const m = method();
    const questions = questionsOfMethod(m);
    expect(questions.map((q) => q.id)).toEqual(["card:name", "card:why", "card:risk"]);
    for (const q of questions) {
      expect(q.step.id).toBe("card");
      if (q.format.kind !== "fields" || q.format.fields.length !== 1) throw new Error(`expected single-field format for ${q.id}`);
    }
    expect(questions[0].format).toMatchObject({ kind: "fields", fields: [{ id: "name" }] });
    expect(questions[1].prompt).toContain("Why it matters");
    expect(questionById(m, "card:why")).toEqual(questions[1]);
  });

  // If this fails: a multi-section list step must become one question per section (id stepId:sectionId), each with only that section.
  it("splits a multi-section list step into one question per section", () => {
    const questions = questionsOfMethod(listMethod(false));
    expect(questions.map((q) => q.id)).toEqual(["lists:likes", "lists:dislikes", "pick"]);
    const likes = questions[0];
    if (likes.format.kind !== "list" || likes.format.sections.length !== 1) throw new Error("expected single-section list format");
    expect(likes.format.sections[0].id).toBe("likes");
    expect(likes.prompt).toContain("Likes");
  });

  // If this fails: a single-part step must stay one whole-step question with the step id, not a :part suffix.
  it("keeps a single-field step as one whole question", () => {
    const m = method({
      steps: [{ id: "only", prompt: "One field", format: { kind: "fields", fields: [{ id: "f", label: "F", required: true }] } }],
    });
    expect(questionsOfMethod(m).map((q) => q.id)).toEqual(["only"]);
  });

  // If this fails: questionById on an unknown id must throw so a stored round can never silently map to another question.
  it("questionById throws for an unknown question id", () => {
    expect(() => questionById(method(), "card:bogus")).toThrow(/no question/);
    expect(() => questionById(method(), "nope")).toThrow(/no question/);
  });
});

describe("item quota capping", () => {
  // If this fails: a list section demanding 20 items would blow the 30-minute session, so the question must cap the minimum at ITEMS_MIN_CAP.
  it("caps list section minimums at ITEMS_MIN_CAP", () => {
    const likes = questionById(listMethod(false), "lists:likes");
    if (likes.format.kind !== "list") throw new Error("expected list question");
    expect(likes.format.sections[0].min).toBe(ITEMS_MIN_CAP);
    expect(ITEMS_MIN_CAP).toBe(3);
    const dislikes = questionById(listMethod(false), "lists:dislikes");
    if (dislikes.format.kind !== "list") throw new Error("expected list question");
    expect(dislikes.format.sections[0].min).toBe(1);
  });

  // If this fails: combine/photo/table quotas over the cap must also be lowered in the question format, while the catalog step stays untouched.
  it("caps combine, photos and open-table minimums without mutating the step", () => {
    const m = method({
      steps: [
        { id: "c", prompt: "Combine", format: { kind: "combine", decks: [{ id: "d", label: "D", options: { from: "fixed", options: ["a", "b"] } }], min: 9 } },
        { id: "p", prompt: "Photos", format: { kind: "photos", min: 12, max: 20 } },
        {
          id: "t",
          prompt: "Table",
          format: { kind: "table", columns: [{ id: "c1", label: "C", required: true, type: "text" }], rows: { from: "open", min: 8 } },
        },
      ],
    });
    const [c, p, t] = questionsOfMethod(m);
    if (c.format.kind !== "combine" || p.format.kind !== "photos" || t.format.kind !== "table" || t.format.rows.from !== "open") {
      throw new Error("fixture drift");
    }
    expect(c.format.min).toBe(ITEMS_MIN_CAP);
    expect(p.format.min).toBe(ITEMS_MIN_CAP);
    expect(t.format.rows.min).toBe(ITEMS_MIN_CAP);
    if (m.steps[1].format.kind !== "photos") throw new Error("fixture drift");
    expect(m.steps[1].format.min).toBe(12);
  });
});

describe("mergeAnswers", () => {
  // If this fails: partial fields answers from separate questions must merge back into one fields answer for the step.
  it("merges fields parts of one step into a single answer", () => {
    const merged = mergeAnswers([
      { card: fieldsAnswer({ name: "Kite" }) },
      { card: fieldsAnswer({ why: "For kids" }) },
      { card: fieldsAnswer({ risk: "Wind" }) },
    ]);
    expect(merged).toEqual({ card: { kind: "fields", values: { name: "Kite", why: "For kids", risk: "Wind" } } });
  });

  // If this fails: partial list answers from separate sections must merge back into one list answer for the step.
  it("merges list section parts of one step into a single answer", () => {
    const merged = mergeAnswers([
      { lists: listAnswer({ likes: ["a"] }) },
      { lists: listAnswer({ dislikes: ["b"] }) },
    ]);
    expect(merged).toEqual({ lists: { kind: "list", sections: { likes: ["a"], dislikes: ["b"] } } });
  });

  // If this fails: a later non-fields/list answer must replace, and a later field value must win over an earlier one for the same field.
  it("later answers replace others, later field values win", () => {
    expect(mergeAnswers([{ q: { kind: "text", text: "old" } }, { q: { kind: "text", text: "new" } }])).toEqual({
      q: { kind: "text", text: "new" },
    });
    expect(mergeAnswers([{ card: fieldsAnswer({ name: "old" }) }, { card: fieldsAnswer({ name: "new" }) }])).toEqual({
      card: { kind: "fields", values: { name: "new" } },
    });
  });
});

describe("currentRun", () => {
  // If this fails: only the trailing rounds of the method form its run; a different method in between ends the run.
  it("returns only trailing rounds of the method", () => {
    const s = session({
      history: [
        round("m-list", "lists:likes", { lists: listAnswer({ likes: ["a"] }) }),
        round("other", "q1", { q1: { kind: "text", text: "x y z" } }),
        round("m-list", "lists:dislikes", { lists: listAnswer({ dislikes: ["b"] }) }),
      ],
    });
    expect(currentRun(s, "m-list").map((r) => r.questionId)).toEqual(["lists:dislikes"]);
    expect(currentRun(s, "other").map((r) => r.questionId)).toEqual([]);
  });
});

describe("openQuestions", () => {
  // If this fails: an already-asked (answered or skipped) question must never be offered again in the same run.
  it("excludes asked questions, answered or skipped", () => {
    const m = method();
    const s = session({
      history: [
        round("m-fields", "card:name", { card: fieldsAnswer({ name: "Kite" }) }),
        round("m-fields", "card:why", {}, true),
      ],
    });
    expect(openQuestions(s, m).map((q) => q.id)).toEqual(["card:risk"]);
  });

  // If this fails: a question whose option source cannot yet resolve to enough items must stay closed until the source step is answered.
  it("excludes questions whose step option source is not yet resolvable", () => {
    const m = listMethod(false);
    const fresh = session();
    expect(openQuestions(fresh, m).map((q) => q.id)).toEqual(["lists:likes", "lists:dislikes"]);

    const oneItem = session({
      history: [round("m-list", "lists:likes", { lists: listAnswer({ likes: ["only one item"] }) })],
    });
    expect(openQuestions(oneItem, m).map((q) => q.id)).toEqual(["lists:dislikes"]);

    const twoItems = session({
      history: [round("m-list", "lists:likes", { lists: listAnswer({ likes: ["one item", "two item"] }) })],
    });
    expect(openQuestions(twoItems, m).map((q) => q.id)).toEqual(["lists:dislikes", "pick"]);
  });

  // If this fails: a repeatable method asked in an earlier, finished run must offer its questions again in a new run.
  it("repeatable method reopens questions outside the current run", () => {
    const m = listMethod(true);
    const s = session({
      history: [
        round("m-list", "lists:likes", { lists: listAnswer({ likes: ["one", "two"] }) }),
        round("other", "q1", { q1: { kind: "text", text: "x y z" } }),
      ],
    });
    expect(openQuestions(s, m).map((q) => q.id)).toContain("lists:likes");
  });

  // If this fails: a non-repeatable method asked anywhere earlier in the session must never reopen, even after another method intervened.
  it("non-repeatable method stays closed for questions asked anywhere earlier", () => {
    const m = listMethod(false);
    const s = session({
      history: [
        round("m-list", "lists:likes", { lists: listAnswer({ likes: ["one", "two"] }) }),
        round("other", "q1", { q1: { kind: "text", text: "x y z" } }),
      ],
    });
    expect(openQuestions(s, m).map((q) => q.id)).not.toContain("lists:likes");
    expect(openQuestions(s, m).map((q) => q.id)).toContain("lists:dislikes");
  });
});
