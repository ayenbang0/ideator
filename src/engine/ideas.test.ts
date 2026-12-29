import { describe, expect, it } from "vitest";
import { findQuote } from "./ideas";

describe("findQuote", () => {
  // If this fails: a user's own phrase containing a punctuation-only token (`solar - kites`) can never be quoted back, because the dash shifts token alignment.
  it("matches a quote containing a punctuation-only token against itself", () => {
    expect(findQuote("solar - kites fly high", "solar - kites")).toBe("solar - kites");
  });

  // If this fails: punctuation-only tokens in the quote must not block a match either.
  it("ignores punctuation-only tokens in the quote", () => {
    expect(findQuote("solar kites fly high", "solar - kites")).toBe("solar kites");
    expect(findQuote("solar - kites fly high", "solar kites")).toBe("solar - kites");
  });

  // If this fails: ignoring punctuation must not invent a match for words that are not adjacent in the text.
  it("does not match non-adjacent words", () => {
    expect(findQuote("solar panels and paper kites", "solar kites")).toBeNull();
  });

  // If this fails: a quote of pure punctuation has no comparable words and must match nothing.
  it("returns null for a punctuation-only quote", () => {
    expect(findQuote("solar - kites", "- —")).toBeNull();
  });
});
