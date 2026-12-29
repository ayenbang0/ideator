import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "./Markdown";

/** Rendered structure without styling: these tests pin what is drawn, not how it looks. */
const html = (source: string): string =>
  renderToStaticMarkup(<Markdown source={source} />).replaceAll(/ class="[^"]*"/g, "");

describe("Markdown", () => {
  // If this fails: a table the agent writes reaches the user as rows of pipes.
  it("draws a table as a table", () => {
    const out = html("| You said | Next |\n| --- | --- |\n| drones | why |");
    expect(out).toContain('<th scope="col"');
    expect(out).toContain(">drones</td>");
    expect(out).not.toContain("|");
  });

  // If this fails: a task list shows "[x]" instead of a checkbox.
  it("draws task items as checkboxes carrying their state", () => {
    const out = html("- [x] done thing\n- [ ] open thing");
    expect(out).toContain('type="checkbox" disabled="" aria-label="Done" checked=""');
    expect(out).toContain('aria-label="Not done"');
    expect(out).not.toContain("[x]");
  });

  // If this fails: nested lists or ordered numbering are flattened.
  it("keeps list nesting and the first number", () => {
    const out = html("3. three\n   - inner");
    expect(out).toContain('<ol start="3"');
    expect(out).toContain("<ul><li><p>inner</p></li></ul>");
  });

  // If this fails: prompt-injected model output can run script or plant a link.
  it("never emits model HTML or a clickable target", () => {
    const out = html('<img src=x onerror=alert(1)> [click](javascript:alert(1)) ![pic](https://x.example/p.png)');
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<a ");
    expect(out).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(out).toContain("click (javascript:alert(1))");
    expect(out).toContain("pic");
  });

  // If this fails: character references show up raw as "&amp;".
  it("decodes character references once", () => {
    expect(html("R&amp;D &#233; &nope;")).toContain("<p>R&amp;D é &amp;nope;</p>");
  });

  // If this fails: an empty reason or lead crashes the card.
  it("draws nothing for empty text", () => {
    expect(html("   ")).toBe("<div></div>");
  });
});
