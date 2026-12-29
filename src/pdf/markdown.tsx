/** Agent-written Markdown drawn in the PDF: lists, checkboxes, tables, emphasis. */
import { StyleSheet, Text, View } from "@react-pdf/renderer";
import type { ReactElement } from "react";
import { parseMarkdown, type Block, type Inline, type ListItem } from "../lib/markdown";
import { ACCENT, BORDER, MUTED, SURFACE } from "./theme";
import { PLAIN, runSpans, type Face, type RichTextStyle } from "./text";

const styles = StyleSheet.create({
  block: { marginBottom: 3 },
  bold: { fontWeight: 700 },
  code: { backgroundColor: SURFACE },
  codeBlock: { backgroundColor: SURFACE, padding: 6 },
  del: { textDecoration: "line-through" },
  item: { flexDirection: "row" },
  marker: { width: 16 },
  box: { width: 8, height: 8, marginTop: 3, borderWidth: 1, borderColor: MUTED },
  boxChecked: { backgroundColor: ACCENT, borderColor: ACCENT },
  itemBody: { flex: 1 },
  table: { borderTopWidth: 1, borderLeftWidth: 1, borderColor: BORDER, marginBottom: 4 },
  row: { flexDirection: "row" },
  cell: { flex: 1, padding: 3, borderRightWidth: 1, borderBottomWidth: 1, borderColor: BORDER },
  headerCell: {},
  quote: { color: MUTED, paddingLeft: 8, marginBottom: 3 },
  rule: { borderBottomWidth: 1, borderColor: BORDER, marginVertical: 4 },
});

function spans(nodes: readonly Inline[], face: Face): ReactElement[] {
  return nodes.map((node, i) => {
    switch (node.type) {
      case "text":
        return <Text key={i}>{runSpans(node.text, face)}</Text>;
      case "code":
        return (
          <Text key={i} style={styles.code}>
            {runSpans(node.text, face)}
          </Text>
        );
      case "strong":
        return <Text key={i}>{spans(node.children, { ...face, bold: true })}</Text>;
      case "em":
        return <Text key={i}>{spans(node.children, { ...face, italic: true })}</Text>;
      case "del":
        return (
          <Text key={i} style={styles.del}>
            {spans(node.children, face)}
          </Text>
        );
      case "break":
        return <Text key={i}>{"\n"}</Text>;
    }
  });
}

function Item({ item, marker, style }: { item: ListItem; marker: string; style: RichTextStyle }): ReactElement {
  return (
    <View style={styles.item}>
      <View style={styles.marker}>
        {item.checked === null ? (
          <Text style={style}>{marker}</Text>
        ) : (
          <View style={item.checked ? [styles.box, styles.boxChecked] : styles.box} />
        )}
      </View>
      <View style={styles.itemBody}>{item.children.map((child, i) => draw(child, i, style))}</View>
    </View>
  );
}

function draw(node: Block, key: number, style: RichTextStyle): ReactElement {
  switch (node.type) {
    case "paragraph":
    case "heading":
      return (
        <Text key={key} style={node.type === "heading" ? [style, styles.block, styles.bold] : [style, styles.block]}>
          {spans(node.children, PLAIN)}
        </Text>
      );
    case "list":
      return (
        <View key={key} style={styles.block}>
          {node.items.map((item, i) => (
            <Item key={i} item={item} marker={node.ordered ? `${node.start + i}.` : "•"} style={style} />
          ))}
        </View>
      );
    case "table":
      return (
        <View key={key} style={styles.table}>
          <View style={styles.row} wrap={false}>
            {node.header.map((cell, i) => (
              <View key={i} style={[styles.cell, styles.headerCell]}>
                <Text style={[style, styles.bold]}>{spans(cell, { ...PLAIN, bold: true })}</Text>
              </View>
            ))}
          </View>
          {node.rows.map((row, r) => (
            <View key={r} style={styles.row} wrap={false}>
              {row.map((cell, c) => (
                <View key={c} style={styles.cell}>
                  <Text style={style}>{spans(cell, PLAIN)}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      );
    case "quote":
      return (
        <View key={key} style={styles.quote}>
          {node.children.map((child, i) => draw(child, i, style))}
        </View>
      );
    case "code":
      return (
        <Text key={key} style={[style, styles.block, styles.codeBlock]}>
          {runSpans(node.text, PLAIN)}
        </Text>
      );
    case "rule":
      return <View key={key} style={styles.rule} />;
  }
}

/** @precondition `source` is untrusted text; `style` sets the text face of every block. */
export function MarkdownPdf({ source, style }: { source: string; style: RichTextStyle }): ReactElement {
  return <View>{parseMarkdown(source).map((node, i) => draw(node, i, style))}</View>;
}
