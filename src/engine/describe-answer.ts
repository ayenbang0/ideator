/**
 * Turning a stored answer into display blocks: the one place that knows
 * what an answer means. Every label lookup (field names, section titles,
 * scale statements, table columns, deck names) lives here, so the web
 * history and the PDF only draw blocks and never see an internal id.
 *
 * `format` supplies labels only; when it is absent or of another kind the
 * answer's own ids stand in as labels.
 */
import type { Answer, AnswerFormat } from "./formats";

/** One drawable piece of an answer. Drawers switch on `kind` and nothing else. */
export type AnswerBlock =
  | { kind: "text"; label: string | null; text: string }
  | {
      kind: "items";
      label: string | null;
      items: readonly string[];
      ordered: boolean;
      /** Rank only: only the first `top` positions count, when set. */
      top: number | null;
    }
  | {
      kind: "rating";
      label: string;
      value: number;
      min: number | null;
      max: number | null;
      minLabel: string | null;
      maxLabel: string | null;
    }
  | {
      kind: "table";
      columns: readonly string[];
      rows: readonly { label: string | null; cells: readonly string[] }[];
    }
  | {
      kind: "sketch";
      shape: string;
      strokes: readonly (readonly (readonly [number, number])[])[];
      caption: string;
    }
  | { kind: "photo"; label: string; caption: string; image?: string };

/** True when the user wrote or drew anything in `value`. */
function filled(value: string | undefined): boolean {
  return value !== undefined && value.trim() !== "";
}

/** The filled entries of `items`, in order, untrimmed (the user's words stay verbatim). */
function filledItems(items: readonly string[]): string[] {
  return items.filter((item) => item.trim() !== "");
}

/**
 * Ordered ids from `formatIds` first, then any ids present only in
 * `answerIds`, each paired with its format label (the id itself when the
 * format has no such id).
 */
function orderedLabels(
  formatIds: readonly string[],
  labels: ReadonlyMap<string, string>,
  answerIds: readonly string[],
): { id: string; label: string }[] {
  const seen = new Set<string>();
  const out: { id: string; label: string }[] = [];
  for (const id of [...formatIds, ...answerIds]) {
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, label: labels.get(id) ?? id });
  }
  return out;
}

/**
 * The display blocks for `answer`, labelled from `format` where it matches
 * the answer's kind.
 *
 * @returns blocks in reading order; the empty array exactly when the answer
 *   holds nothing the user wrote, picked, drew or captioned.
 * @postcondition no block carries an internal step/field id as its label
 *   when `format` knows that id.
 */
export function describeAnswer(answer: Answer, format?: AnswerFormat): AnswerBlock[] {
  switch (answer.kind) {
    case "text":
      return filled(answer.text) ? [{ kind: "text", label: null, text: answer.text }] : [];
    case "fields": {
      const known = format?.kind === "fields" ? format : undefined;
      const labels = new Map((known?.fields ?? []).map((f) => [f.id, f.label]));
      return orderedLabels(
        known?.fields.map((f) => f.id) ?? [],
        labels,
        Object.keys(answer.values),
      ).flatMap(({ id, label }) => {
        const value = answer.values[id];
        return filled(value) ? [{ kind: "text" as const, label, text: value! }] : [];
      });
    }
    case "list": {
      const known = format?.kind === "list" ? format : undefined;
      const labels = new Map((known?.sections ?? []).map((s) => [s.id, s.label]));
      return orderedLabels(
        known?.sections.map((s) => s.id) ?? [],
        labels,
        Object.keys(answer.sections),
      ).flatMap(({ id, label }) => {
        const items = filledItems(answer.sections[id] ?? []);
        return items.length > 0 ? [{ kind: "items" as const, label, items, ordered: false, top: null }] : [];
      });
    }
    case "choice": {
      const items = [...answer.selected, ...(filled(answer.custom) ? [answer.custom!] : [])];
      return items.length > 0 ? [{ kind: "items", label: null, items, ordered: false, top: null }] : [];
    }
    case "scale": {
      const known = format?.kind === "scale" ? format : undefined;
      const labels = new Map((known?.statements ?? []).map((s) => [s.id, s.label]));
      return orderedLabels(
        known?.statements.map((s) => s.id) ?? [],
        labels,
        Object.keys(answer.values),
      ).flatMap(({ id, label }) => {
        const value = answer.values[id];
        return value === undefined
          ? []
          : [
              {
                kind: "rating" as const,
                label,
                value,
                min: known?.min ?? null,
                max: known?.max ?? null,
                minLabel: known?.minLabel ?? null,
                maxLabel: known?.maxLabel ?? null,
              },
            ];
      });
    }
    case "table": {
      const known = format?.kind === "table" ? format : undefined;
      const columnLabels = new Map((known?.columns ?? []).map((c) => [c.id, c.label]));
      const columnIds: string[] = [];
      for (const row of answer.rows) {
        for (const id of Object.keys(row.cells)) {
          if (!columnIds.includes(id)) columnIds.push(id);
        }
      }
      const orderedPairs = orderedLabels(
        known?.columns.map((c) => c.id) ?? [],
        columnLabels,
        columnIds,
      );
      const ordered = orderedPairs.map(({ label }) => label);
      const ids = orderedPairs.map(({ id }) => id);
      const rows = answer.rows.map((row) => ({
        label: row.label,
        cells: ids.map((id) => row.cells[id] ?? ""),
      }));
      const hasContent =
        rows.some((row) => row.label !== null && filled(row.label)) ||
        rows.some((row) => row.cells.some((cell) => filled(cell)));
      return hasContent ? [{ kind: "table", columns: ordered, rows }] : [];
    }
    case "rank":
      return answer.order.length > 0
        ? [
            {
              kind: "items",
              label: null,
              items: [...answer.order],
              ordered: true,
              top: format?.kind === "rank" ? (format.top ?? null) : null,
            },
          ]
        : [];
    case "combine": {
      const known = format?.kind === "combine" ? format : undefined;
      const labels = new Map((known?.decks ?? []).map((d) => [d.id, d.label]));
      const picks = orderedLabels(
        known?.decks.map((d) => d.id) ?? [],
        labels,
        Object.keys(answer.picks),
      ).flatMap(({ id, label }) => {
        const value = answer.picks[id];
        return filled(value) ? [{ kind: "text" as const, label, text: value! }] : [];
      });
      const items = filledItems(answer.items);
      return [
        ...picks,
        ...(items.length > 0
          ? [
              {
                kind: "items" as const,
                label: "What this combination suggests",
                items,
                ordered: false,
                top: null,
              },
            ]
          : []),
      ];
    }
    case "sketch":
      return filled(answer.shape) || answer.strokes.length > 0 || filled(answer.caption)
        ? [{ kind: "sketch", shape: answer.shape, strokes: answer.strokes, caption: answer.caption }]
        : [];
    case "photos":
      return answer.items.map((item, i) => ({
        kind: "photo" as const,
        label: `Photo ${i + 1}`,
        caption: item.caption,
        ...(item.image !== undefined ? { image: item.image } : {}),
      }));
  }
}
