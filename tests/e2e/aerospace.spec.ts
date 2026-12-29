/**
 * The whole product through a real browser with the scripted model: start from
 * "Product idea for Aerospace", answer one question at a time (whatever format
 * each question uses), take a suggestion, force a pivot, let the stage budgets
 * carry the session to the finished notice within budget, and read the
 * downloaded PDF back.
 */
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { methodById } from "../../src/engine/catalog/index";
import type { FormatKind } from "../../src/engine/formats";
import { FINAL_BUDGET, STAGE_BUDGET } from "../../src/engine/pacing";
import { ITEMS_MIN_CAP } from "../../src/engine/questions";
import type { Step } from "../../src/engine/method";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

/** Every string typed is new, because repeating earlier text counts as unproductive. */
let typed = 0;
const fresh = (): string => `Reusable heat tile concept ${++typed} for small aircraft`;

type Write = () => string;

/** Total questions the pacing budgets allow: four stages, then the write-up. */
const MAX_QUESTIONS =
  Object.values(STAGE_BUDGET).reduce((sum, budget) => sum + budget, 0) + FINAL_BUDGET;

/** Fill only still-empty controls, so a taken suggestion is kept, not overwritten. */
async function fillEmpty(controls: Locator, write: Write): Promise<void> {
  for (let i = 0; i < (await controls.count()); i += 1) {
    const control = controls.nth(i);
    if ((await control.inputValue()).trim() === "") await control.fill(write());
  }
}

async function addUntil(items: Locator, add: Locator, wanted: number): Promise<void> {
  while ((await items.count()) < wanted) await add.click();
}

/** The catalog step behind the visible format frame (for its capped quotas). */
function stepOf(methodId: string, stepId: string): Step {
  const step = methodById(methodId).steps.find((s) => s.id === stepId);
  if (!step) throw new Error(`Method ${methodId} has no step ${stepId}.`);
  return step;
}

/** Fill the one visible question with a valid answer for its (narrowed) format. */
async function answerQuestion(
  page: Page,
  frame: Locator,
  step: Step,
  write: Write,
): Promise<void> {
  const format = step.format;
  switch (format.kind) {
    case "text":
      await fillEmpty(frame.locator("textarea, input[type=text]"), write);
      return;
    case "fields":
      await fillEmpty(frame.locator("textarea"), write);
      return;
    case "list": {
      // One section is shown per question; its legend names the capped quota.
      const group = frame.locator("fieldset").first();
      const legend = (await group.locator("legend").innerText()).match(/at least (\d+)/);
      const wanted = legend ? Number(legend[1]) : Math.min(format.sections[0]?.min ?? 1, ITEMS_MIN_CAP);
      const inputs = group.locator("input[type=text]");
      await addUntil(inputs, group.getByRole("button", { name: /^Add item to/ }), wanted);
      await fillEmpty(inputs, write);
      return;
    }
    case "table": {
      const rows = frame.locator("fieldset");
      if (format.rows.from === "open") {
        await addUntil(
          rows,
          frame.getByRole("button", { name: "Add row" }),
          Math.min(format.rows.min, ITEMS_MIN_CAP),
        );
      }
      await expect(rows.first()).toBeVisible();
      for (let r = 0; r < (await rows.count()); r += 1) {
        const row = rows.nth(r);
        const selects = row.locator("select");
        for (let i = 0; i < (await selects.count()); i += 1) await selects.nth(i).selectOption({ index: 1 });
        const numbers = row.locator("input[type=number]");
        for (let i = 0; i < (await numbers.count()); i += 1) {
          await numbers.nth(i).fill((await numbers.nth(i).getAttribute("max")) ?? "1");
        }
        await fillEmpty(row.locator("input[type=text], textarea"), write);
      }
      return;
    }
    case "choice": {
      const boxes = frame.locator("input[type=checkbox]");
      const wanted = Math.max(format.min, 1);
      const offered = await boxes.count();
      for (let i = 0; i < Math.min(wanted, offered); i += 1) await boxes.nth(i).check();
      if (offered < wanted) await fillEmpty(frame.getByLabel("Add your own"), write);
      return;
    }
    case "rank":
      await expect(frame.getByRole("listitem").first()).toBeVisible();
      return;
    case "combine": {
      const decks = frame.locator("select");
      for (let i = 0; i < (await decks.count()); i += 1) await decks.nth(i).selectOption({ index: 1 });
      const ideas = frame.locator("input[type=text]");
      await addUntil(
        ideas,
        frame.getByRole("button", { name: "Add combination idea" }),
        Math.min(format.min, ITEMS_MIN_CAP),
      );
      await fillEmpty(ideas, write);
      return;
    }
    case "scale": {
      const groups = frame.getByRole("radiogroup");
      for (let i = 0; i < (await groups.count()); i += 1) await groups.nth(i).locator("label").last().click();
      return;
    }
    case "sketch": {
      await frame.getByRole("radiogroup", { name: "Starting shape" }).locator("label").first().click();
      const canvas = frame.locator("canvas");
      await canvas.scrollIntoViewIfNeeded();
      const box = await canvas.boundingBox();
      if (!box) throw new Error("The sketch canvas has no size.");
      await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.7, { steps: 5 });
      await page.mouse.up();
      await fillEmpty(frame.getByLabel("Caption", { exact: true }), write);
      return;
    }
    case "photos": {
      await frame.getByLabel("Add photos").setInputFiles({ name: "pixel.png", mimeType: "image/png", buffer: PIXEL });
      const captions = frame.getByLabel(/^Caption for photo/);
      await expect(captions).toHaveCount(1);
      await addUntil(
        captions,
        frame.getByRole("button", { name: /^Add a described photo/ }),
        Math.max(Math.min(format.min, ITEMS_MIN_CAP), 1),
      );
      await fillEmpty(captions, write);
      return;
    }
  }
}

const squash = (text: string): string => text.replace(/[\s\u00ad-]+/g, "");

async function pdfText(path: string): Promise<string> {
  const pdf = await getDocument({ data: new Uint8Array(await readFile(path)) }).promise;
  let text = "";
  for (let p = 1; p <= pdf.numPages; p += 1) {
    const content = await (await pdf.getPage(p)).getTextContent();
    text += content.items.map((item) => ("str" in item ? item.str : "")).join("");
  }
  return text;
}

// If this fails: a user cannot get from a starting prompt to an exported idea,
// because some answer format, the suggestion take-up, the pivot, the pacing
// budgets or the PDF is broken.
test("brainstorms an aerospace product one question at a time to a PDF", async ({ page }) => {
  test.setTimeout(600_000);
  const consoleErrors: string[] = [];
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  let turnResponses = 0;
  let lastTurnStatus = 0;
  page.on("response", (response) => {
    if (response.url().endsWith("/api/turn")) {
      turnResponses += 1;
      lastTurnStatus = response.status();
    }
  });

  const finishedHeading = page.getByRole("heading", {
    name: /Your finished idea is written|Your session is complete/,
  });
  const isFinished = async (): Promise<boolean> => finishedHeading.isVisible().catch(() => false);

  /** Click an action that always asks the server for the next question, and wait for the reply. */
  async function turn(action: () => Promise<void>): Promise<void> {
    const before = turnResponses;
    const reply = page.waitForResponse((r) => r.url().endsWith("/api/turn"));
    await action();
    expect((await reply).status()).toBe(200);
    expect(turnResponses).toBeGreaterThan(before);
    await expect(page.getByTestId("question-card").getByRole("button", { name: "Next question" })).toBeEnabled();
  }

  await page.goto("/");
  await page.getByLabel("Provider").selectOption("scripted");
  await expect(page.getByLabel("Model")).not.toHaveValue("");
  await page.getByLabel("What do you want to explore?").fill("Product idea for Aerospace");
  await turn(() => page.getByRole("button", { name: "Start brainstorming" }).click());

  const covered = new Set<FormatKind>();
  const answeredMethods: string[] = [];
  const typedTexts: string[] = [];
  const write: Write = () => {
    const text = fresh();
    typedTexts.push(text);
    return text;
  };
  let tookSuggestion = false;
  let pivoted = false;
  let askedCount = 0;

  while (!(await isFinished())) {
    expect(askedCount, "questions asked beyond the pacing budgets").toBeLessThanOrEqual(MAX_QUESTIONS);
    const card = page.getByTestId("question-card");
    await expect(card).toBeVisible();
    const methodId = await card.getAttribute("method-id");
    if (!methodId) throw new Error("The question card does not name its method.");
    const frame = card.locator('[data-testid^="format-"]');
    await expect(frame).toBeVisible();
    const testId = await frame.getAttribute("data-testid");
    const stepId = await frame.getAttribute("data-step-id");
    if (!testId || !stepId) throw new Error("The answer frame does not name its format or step.");
    const kind = testId.replace(/^format-/, "") as FormatKind;
    covered.add(kind);

    // Take the scripted suggestion once, on the first question that offers one.
    if (!tookSuggestion && (kind === "text" || kind === "fields" || kind === "list")) {
      const suggestion = card.getByRole("button", { name: "Scripted suggestion one", exact: true });
      if (await suggestion.isVisible().catch(() => false)) {
        await suggestion.click();
        await expect(frame.locator("textarea, input[type=text]").first()).not.toHaveValue("");
        tookSuggestion = true;
        typedTexts.push("Scripted suggestion one");
      }
    }

    await answerQuestion(page, frame, stepOf(methodId, stepId), write);
    answeredMethods.push(methodId);
    askedCount += 1;

    // Submit: a turn asks the next question, except after the last write-up
    // answer, which finishes locally with no turn at all.
    const before = turnResponses;
    await card.getByRole("button", { name: "Next question" }).click();
    await expect
      .poll(async () => turnResponses > before || (await isFinished()), { timeout: 60_000 })
      .toBeTruthy();
    if (turnResponses > before) expect(lastTurnStatus).toBe(200);
    if (!(await isFinished())) await expect(card.getByRole("alert")).toHaveCount(0);

    // Force one pivot early: the pending question is skipped, direction changes.
    if (!pivoted && answeredMethods.length >= 2 && !(await isFinished())) {
      await turn(() => page.getByRole("button", { name: "Pivot direction" }).click());
      askedCount += 1; // the dropped pending question was recorded as skipped
      pivoted = true;
      const notice = page.getByTestId("pivot-notice");
      await expect(notice).toContainText("You asked for another angle");
    }
  }

  await expect(finishedHeading).toBeVisible();
  await expect(page.getByRole("button", { name: "Ask me one more" })).toBeVisible();
  expect(askedCount, "total questions (answered + the pivoted skip)").toBeLessThanOrEqual(MAX_QUESTIONS);
  expect(tookSuggestion, "a suggestion was taken").toBe(true);
  expect(pivoted, "a pivot was forced").toBe(true);
  expect(covered.size).toBeGreaterThan(0);

  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
  const text = squash(await pdfText(await download.path()));

  expect(text).toContain(squash("Product idea for Aerospace"));
  expect(text).toContain(squash("Your finished idea"));
  for (const sentence of typedTexts) expect(text, `PDF lacks typed answer: ${sentence}`).toContain(squash(sentence));
  for (const id of new Set(answeredMethods)) expect(text, `history lacks ${id}`).toContain(squash(methodById(id).title));
  expect(consoleErrors).toEqual([]);
});
