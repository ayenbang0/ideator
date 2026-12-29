/**
 * Readable rendering of answer blocks in the PDF. This module only draws:
 * what an answer means (and every label) is decided once by
 * `describeAnswer` in engine/describe-answer.ts.
 */
import { Image, Polyline, Rect, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import type { ReactElement } from "react";
import type { AnswerBlock } from "../engine/describe-answer";
import { FAMILY_BASE } from "./fonts";
import { ACCENT, BORDER, INK, MUTED, SURFACE } from "./theme";
import { RichText } from "./text";

const styles = StyleSheet.create({
  label: { fontFamily: [FAMILY_BASE], fontSize: 8.5, lineHeight: 1.3, color: MUTED },
  body: { fontFamily: [FAMILY_BASE], fontSize: 10, lineHeight: 1.45, color: INK },
  empty: { fontFamily: [FAMILY_BASE], fontSize: 10, fontStyle: "italic", color: MUTED },
  row: { marginBottom: 10 },
  bullet: { flexDirection: "row", marginBottom: 2 },
  bulletMark: { fontFamily: [FAMILY_BASE], fontSize: 10, color: MUTED, width: 12 },
  bulletText: { flex: 1 },
  sectionTitle: { fontFamily: [FAMILY_BASE], fontSize: 9.5, fontWeight: 700, color: INK, marginTop: 4, marginBottom: 2 },
  table: { borderWidth: 1, borderColor: BORDER, marginTop: 2, marginBottom: 6 },
  tableHeadRow: { flexDirection: "row", borderBottomWidth: 1, borderColor: BORDER },
  tableRow: { flexDirection: "row", borderBottomWidth: 1, borderColor: BORDER },
  tableCell: { flex: 1, padding: 4 },
  tableCellText: { fontFamily: [FAMILY_BASE], fontSize: 8.5, lineHeight: 1.35, color: INK },
  tableHeadText: { fontFamily: [FAMILY_BASE], fontSize: 8.5, fontWeight: 700, color: INK },
  barOuter: { width: 150, height: 4, backgroundColor: SURFACE, borderWidth: 1, borderColor: BORDER, marginTop: 3 },
  barInner: { height: 4, backgroundColor: ACCENT },
  sketchBox: { borderWidth: 1, borderColor: BORDER, backgroundColor: SURFACE, marginVertical: 4 },
  photoPlaceholder: {
    width: 200,
    height: 70,
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: BORDER,
    justifyContent: "center",
    padding: 6,
    marginVertical: 4,
  },
  photo: { width: 200, height: 140, objectFit: "contain", marginVertical: 4 },
  photoItem: { marginBottom: 8 },
});

/**
 * Text up to this length is never split across pages, so a label or heading
 * cannot be left alone at a page foot. Longer text must be free to flow.
 */
export const KEEP_TOGETHER_CHARS = 600;

/** Label above a value; an empty value reads "(no answer)". */
function Labelled({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <View style={styles.row} wrap={value.length > KEEP_TOGETHER_CHARS}>
      <RichText style={styles.label}>{label}</RichText>
      {value.trim() === "" ? (
        <Text style={styles.empty}>(no answer)</Text>
      ) : (
        <RichText style={styles.body}>{value}</RichText>
      )}
    </View>
  );
}

/**
 * One answer block drawn readably.
 * @precondition `block` comes from `describeAnswer` (labels resolved).
 */
function BlockView({ block }: { block: AnswerBlock }): ReactElement {
  switch (block.kind) {
    case "text":
      return block.label === null ? (
        <RichText style={styles.body}>{block.text}</RichText>
      ) : (
        <Labelled label={block.label} value={block.text} />
      );
    case "items":
      return (
        <View style={styles.row}>
          {block.top !== null && <RichText style={styles.label}>{`Only the top ${block.top} count`}</RichText>}
          {block.label !== null && <RichText style={styles.sectionTitle}>{block.label}</RichText>}
          {block.items.map((item, i) => (
            <View key={i} style={styles.bullet} wrap={false}>
              <Text style={styles.bulletMark}>{block.ordered ? `${i + 1}.` : "•"}</Text>
              <View style={styles.bulletText}>
                <RichText style={styles.body}>{item}</RichText>
              </View>
            </View>
          ))}
        </View>
      );
    case "rating": {
      const range =
        block.min !== null && block.max !== null && block.minLabel !== null && block.maxLabel !== null
          ? ` — ${block.minLabel} ${block.min} to ${block.maxLabel} ${block.max}`
          : "";
      const fraction =
        block.min !== null && block.max !== null && block.max > block.min
          ? Math.min(100, Math.max(0, ((block.value - block.min) / (block.max - block.min)) * 100))
          : undefined;
      const score =
        block.min !== null && block.max !== null
          ? `Score ${block.value} of ${block.min}–${block.max}${range}`
          : `Score ${block.value}`;
      return (
        <View style={styles.row} wrap={false}>
          <RichText style={styles.sectionTitle}>{block.label}</RichText>
          <RichText style={styles.body}>{score}</RichText>
          {fraction !== undefined && (
            <View style={styles.barOuter}>
              <View style={[styles.barInner, { width: `${fraction}%` }]} />
            </View>
          )}
        </View>
      );
    }
    case "table": {
      const hasRowLabels = block.rows.some((row) => row.label !== null && row.label.trim() !== "");
      return (
        <View style={styles.table}>
          <View style={styles.tableHeadRow} wrap={false}>
            {hasRowLabels && (
              <View style={styles.tableCell}>
                <RichText style={styles.tableHeadText}>Row</RichText>
              </View>
            )}
            {block.columns.map((column, i) => (
              <View key={i} style={styles.tableCell}>
                <RichText style={styles.tableHeadText}>{column}</RichText>
              </View>
            ))}
          </View>
          {block.rows.map((row, ri) => (
            <View key={ri} style={styles.tableRow} wrap={false}>
              {hasRowLabels && (
                <View style={styles.tableCell}>
                  <RichText style={styles.tableCellText}>{row.label ?? "—"}</RichText>
                </View>
              )}
              {row.cells.map((cell, ci) => (
                <View key={ci} style={styles.tableCell}>
                  <RichText style={styles.tableCellText}>{cell.trim() === "" ? "—" : cell}</RichText>
                </View>
              ))}
            </View>
          ))}
        </View>
      );
    }
    case "sketch":
      return (
        <View>
          <Labelled label="Shape" value={block.shape} />
          <View style={styles.sketchBox}>
            <Svg viewBox="0 0 100 100" style={{ width: 170, height: 170 }}>
              <Rect x={0} y={0} width={100} height={100} fill="none" stroke={BORDER} strokeWidth={0.5} />
              {block.strokes.map((stroke, i) => (
                <Polyline
                  key={i}
                  points={stroke.map((p) => `${p[0]},${p[1]}`).join(" ")}
                  fill="none"
                  stroke={INK}
                  strokeWidth={0.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
            </Svg>
          </View>
          {block.strokes.length === 0 && <Text style={styles.empty}>Blank sketch</Text>}
          <Labelled label="Caption" value={block.caption} />
        </View>
      );
    case "photo":
      return (
        <View style={styles.photoItem}>
          {block.image !== undefined ? (
            <Image src={block.image} style={styles.photo} />
          ) : (
            <View style={styles.photoPlaceholder}>
              <Text style={styles.empty}>Photo described, not included</Text>
            </View>
          )}
          <Labelled label={block.label} value={block.caption} />
        </View>
      );
  }
}

/**
 * One answer's blocks drawn readably; no blocks reads "(no answer)".
 * @precondition `blocks` comes from `describeAnswer`.
 */
export function AnswerBlocksView({ blocks }: { blocks: readonly AnswerBlock[] }): ReactElement {
  if (blocks.length === 0) return <Text style={styles.empty}>(no answer)</Text>;
  return (
    <View>
      {blocks.map((block, i) => (
        <BlockView key={i} block={block} />
      ))}
    </View>
  );
}
