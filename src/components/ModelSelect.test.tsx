import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ModelSelect, type ModelChoices } from "./ModelSelect";

/** One sample per status; a new status fails the typecheck until listed. */
const EMPTY_CASES: Record<ModelChoices["status"], ModelChoices> = {
  ready: { status: "ready", models: [] },
  failed: { status: "failed", message: "The key was rejected." },
  "no-provider": { status: "no-provider" },
  "needs-key": { status: "needs-key" },
  "needs-base-url": { status: "needs-base-url" },
  "needs-sign-in": { status: "needs-sign-in" },
  loading: { status: "loading" },
};

const render = (choices: ModelChoices, model = "") =>
  renderToStaticMarkup(<ModelSelect choices={choices} model={model} onChange={() => {}} />);

describe("ModelSelect", () => {
  // If this fails: a state without a model list lets the user type a model id, or offers a pickable stale one.
  it.each(Object.values(EMPTY_CASES))("is a disabled dropdown with no text input when $status has no models", (choices) => {
    const html = render(choices, "stale-model");
    expect(html).toContain("<select");
    expect(html).toContain("disabled");
    expect(html).not.toContain("<input");
    expect(html).not.toContain("stale-model");
  });

  // If this fails: listed models are not offered, or the chosen one is not shown as chosen.
  it("offers every listed model with the chosen one selected", () => {
    const html = render(
      { status: "ready", models: [{ id: "a", label: "Model A" }, { id: "b", label: "Model B" }] },
      "b",
    );
    expect(html).toContain('<option value="a">Model A</option>');
    expect(html).toContain('<option value="b" selected="">Model B</option>');
  });

  // If this fails: a model-listing error is swallowed and the user sees no reason.
  it("announces why listing failed", () => {
    expect(render(EMPTY_CASES.failed)).toContain('role="alert"');
    expect(render(EMPTY_CASES.failed)).toContain("The key was rejected.");
  });
});
