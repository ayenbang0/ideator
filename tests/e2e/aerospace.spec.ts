/**
 * The whole product through a real browser with the scripted model: start from
 * "Product idea for Aerospace", answer every answer format, force a pivot, walk
 * all stages to the finished idea, and read the downloaded PDF back.
 */
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { METHODS, methodById } from "../../src/engine/catalog/index";
import type { FormatKind } from "../../src/engine/formats";
import type { Method, Step } from "../../src/engine/method";

const ALL_KINDS: readonly FormatKind[] = [...new Set(METHODS.flatMap((m) => m.steps.map((s) => s.format.kind)))];

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

/** Every string typed is new, because repeating earlier text counts as unproductive. */
let typed = 0;
const fresh = (): string => `Reusable heat tile concept ${++typed} for small aircraft`;

type Write = () => string;

async function fillEach(controls: Locator, write: Write): Promise<void> {
  for (let i = 0; i < (await controls.count()); i += 1) await controls.nth(i).fill(write());
}

async function addUntil(items: Locator, add: Locator, wanted: number): Promise<void> {
  while ((await items.count()) < wanted) await add.click();
}

/** Fill one step of the card with a valid answer for its format. */
async function answerStep(page: Page, frame: Locator, step: Step, write: Write): Promise<void> {
  const format = step.format;
  switch (format.kind) {
    case "text":
      await frame.locator("textarea, input[type=text]").fill(write());
      return;
    case "fields":
      await fillEach(frame.locator("textarea"), write);
      return;
    case "list":
      for (const [i, section] of format.sections.entries()) {
        const group = frame.locator("fieldset").nth(i);
        const inputs = group.locator("input[type=text]");
        await addUntil(inputs, group.getByRole("button", { name: /^Add item to/ }), section.min);
        await fillEach(inputs, write);
      }
      return;
    case "table": {
      const rows = frame.locator("fieldset");
      if (format.rows.from === "open") {
        await addUntil(rows, frame.getByRole("button", { name: "Add row" }), format.rows.min);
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
        await fillEach(row.locator("input[type=text], textarea"), write);
      }
      return;
    }
    case "choice": {
      const boxes = frame.locator("input[type=checkbox]");
      const wanted = Math.max(format.min, 1);
      const offered = await boxes.count();
      for (let i = 0; i < Math.min(wanted, offered); i += 1) await boxes.nth(i).check();
      if (offered < wanted) await frame.getByLabel("Add your own").fill(write());
      return;
    }
    case "rank":
      await expect(frame.getByRole("listitem").first()).toBeVisible();
      return;
    case "combine": {
      const decks = frame.locator("select");
      for (let i = 0; i < (await decks.count()); i += 1) await decks.nth(i).selectOption({ index: 1 });
      const ideas = frame.locator("input[type=text]");
      await addUntil(ideas, frame.getByRole("button", { name: "Add combination idea" }), format.min);
      await fillEach(ideas, write);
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
      await frame.getByLabel("Caption", { exact: true }).fill(write());
      return;
    }
    case "photos": {
      await frame.getByLabel("Add photos").setInputFiles({ name: "pixel.png", mimeType: "image/png", buffer: PIXEL });
      const captions = frame.getByLabel(/^Caption for photo/);
      await expect(captions).toHaveCount(1);
      await addUntil(captions, frame.getByRole("button", { name: /^Add a described photo/ }), Math.max(format.min, 1));
      await fillEach(captions, write);
      return;
    }
  }
}

/** Click something that asks the server for the next question and wait for it. */
async function turn(page: Page, action: () => Promise<void>): Promise<void> {
  const reply = page.waitForResponse((r) => r.url().endsWith("/api/turn"));
  await action();
  expect((await reply).status()).toBe(200);
  await expect(page.getByTestId("question-card").getByRole("button", { name: "Submit answers" })).toBeEnabled();
}

async function pendingMethod(page: Page): Promise<Method> {
  const id = await page.getByTestId("question-card").getAttribute("method-id");
  if (!id) throw new Error("The question card does not name its method.");
  return methodById(id);
}

async function answerCard(page: Page, write: Write = fresh): Promise<Method> {
  const method = await pendingMethod(page);
  const card = page.getByTestId("question-card");
  for (const step of method.steps) {
    await answerStep(page, card.locator(`[data-step-id="${step.id}"]`), step, write);
  }
  await turn(page, async () => {
    await card.getByRole("button", { name: "Submit answers" }).click();
    await expect(card.getByRole("alert"), `${method.id} rejected the answers`).toHaveCount(0, { timeout: 500 });
  });
  return method;
}

/** Method ids the toolkit currently offers. */
async function offered(page: Page): Promise<string[]> {
  await page.getByRole("button", { name: "Open toolkit of methods" }).click();
  const ids = await page
    .locator("[cmdk-item]")
    .evaluateAll((items) => items.map((i) => (i.getAttribute("data-value") ?? "").split(" ")[0] ?? ""));
  await page.getByRole("button", { name: "Close toolkit", exact: true }).click();
  return ids;
}

async function pick(page: Page, methodId: string): Promise<void> {
  await page.getByRole("button", { name: "Open toolkit of methods" }).click();
  await turn(page, () => page.locator(`[cmdk-item][data-value^="${methodId} "]`).click());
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
// because some answer format, the pivot rule, a stage gate or the PDF is broken.
test("brainstorms an aerospace product through every format to a PDF", async ({ page }) => {
  test.setTimeout(600_000);
  const consoleErrors: string[] = [];
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await page.getByLabel("Provider").selectOption("scripted");
  await expect(page.getByLabel("Model")).not.toHaveValue("");
  await page.getByLabel("What do you want to explore?").fill("Product idea for Aerospace");
  await turn(page, () => page.getByRole("button", { name: "Start brainstorming" }).click());

  const covered = new Set<FormatKind>();
  const asked: string[] = [];
  const answer = async (): Promise<void> => {
    const method = await answerCard(page);
    asked.push(method.id);
    for (const step of method.steps) covered.add(step.format.kind);
  };

  await answer();

  // Three non-answers in a row must force another angle.
  const notice = page.getByTestId("pivot-notice");
  for (let i = 0; i < 10 && !(await notice.getByText("stopped producing").isVisible()); i += 1) {
    asked.push((await answerCard(page, () => "idk")).id);
  }
  await expect(notice).toContainText("This direction stopped producing");

  const final = page.getByTestId("question-card").and(page.locator('[method-id="final-idea"]'));
  for (let i = 0; i < 120 && !(await final.isVisible()); i += 1) {
    const move = page.getByRole("button", { name: /^Move to / });
    if (await move.isVisible()) {
      await turn(page, () => move.click());
      continue;
    }
    const missing = ALL_KINDS.filter((kind) => !covered.has(kind));
    const adds = (id: string): boolean => methodById(id).steps.some((s) => missing.includes(s.format.kind));
    if (missing.length > 0 && !adds((await pendingMethod(page)).id)) {
      const better = (await offered(page)).find(adds);
      if (better) await pick(page, better);
    }
    await answer();
  }
  await expect(final).toBeVisible();

  const finishedIdea: string[] = [];
  asked.push(
    (
      await answerCard(page, () => {
        const text = fresh();
        finishedIdea.push(text);
        return text;
      })
    ).id,
  );

  expect([...covered].sort(), "answer formats exercised").toEqual([...ALL_KINDS].sort());
  for (let i = 1; i < asked.length; i += 1) expect(asked[i], `round ${i + 1} repeats a method`).not.toBe(asked[i - 1]);
  expect(finishedIdea.length).toBeGreaterThan(0);

  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
  const text = squash(await pdfText(await download.path()));

  expect(text).toContain(squash("Product idea for Aerospace"));
  expect(text).toContain(squash("Your finished idea"));
  for (const sentence of finishedIdea) expect(text).toContain(squash(sentence));
  for (const id of new Set(asked)) expect(text, `history lacks ${id}`).toContain(squash(methodById(id).title));
  expect(consoleErrors).toEqual([]);
});
