/**
 * Markdown written by the agent, parsed into a closed set of blocks so the app
 * and the PDF can draw it as real interface elements.
 */
import { lexer, type Token, type Tokens } from "marked";

export type Inline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "strong" | "em" | "del"; children: Inline[] }
  | { type: "break" };

/** `checked` is null for an item that is not a task. */
export type ListItem = { checked: boolean | null; children: Block[] };

export type Block =
  | { type: "paragraph" | "heading"; children: Inline[] }
  | { type: "list"; ordered: boolean; start: number; items: ListItem[] }
  | { type: "table"; header: Inline[][]; rows: Inline[][][] }
  | { type: "quote"; children: Block[] }
  | { type: "code"; text: string }
  | { type: "rule" };

/**
 * Parse `source` as GitHub-flavoured Markdown, keeping newlines as line breaks.
 *
 * Postconditions: no link target is ever clickable (the label is kept and a
 * different target follows it as text); images become their alt text; raw HTML
 * and anything unrecognised stay as their source text.
 */
export function parseMarkdown(source: string): Block[] {
  return blocks(lexer(source, { gfm: true, breaks: true }));
}

function blocks(tokens: readonly Token[]): Block[] {
  return tokens.flatMap(block);
}

function block(token: Token): Block[] {
  switch (token.type) {
    case "space":
    case "def":
    case "checkbox":
      return [];
    case "paragraph":
    case "heading":
      return [{ type: token.type, children: inlines((token as Tokens.Paragraph | Tokens.Heading).tokens) }];
    case "text": {
      // The text of a tight list item arrives as a block-level text token.
      return [{ type: "paragraph", children: inline(token) }];
    }
    case "list": {
      const list = token as Tokens.List;
      return [
        {
          type: "list",
          ordered: list.ordered,
          start: list.start === "" ? 1 : list.start,
          items: list.items.map((item) => ({
            checked: item.task ? item.checked === true : null,
            children: blocks(item.tokens),
          })),
        },
      ];
    }
    case "table": {
      const table = token as Tokens.Table;
      return [
        {
          type: "table",
          header: table.header.map((cell) => inlines(cell.tokens)),
          rows: table.rows.map((row) => row.map((cell) => inlines(cell.tokens))),
        },
      ];
    }
    case "blockquote":
      return [{ type: "quote", children: blocks((token as Tokens.Blockquote).tokens) }];
    case "code":
      return [{ type: "code", text: (token as Tokens.Code).text }];
    case "hr":
      return [{ type: "rule" }];
    default:
      return [{ type: "paragraph", children: [{ type: "text", text: token.raw.trim() }] }];
  }
}

function inlines(tokens: readonly Token[]): Inline[] {
  return tokens.flatMap(inline);
}

function inline(token: Token): Inline[] {
  switch (token.type) {
    case "text": {
      const { tokens, text } = token as Tokens.Text;
      return tokens ? inlines(tokens) : [{ type: "text", text: decodeEntities(text) }];
    }
    case "escape":
      return [{ type: "text", text: (token as Tokens.Escape).text }];
    case "strong":
    case "em":
    case "del":
      return [{ type: token.type, children: inlines((token as Tokens.Strong | Tokens.Em | Tokens.Del).tokens) }];
    case "codespan":
      return [{ type: "code", text: (token as Tokens.Codespan).text }];
    case "br":
      return [{ type: "break" }];
    case "link": {
      const link = token as Tokens.Link & { autolink?: boolean };
      const label = inlines(link.tokens);
      return link.autolink === true || link.text === link.href
        ? label
        : [...label, { type: "text", text: ` (${link.href})` }];
    }
    case "image":
      return [{ type: "text", text: (token as Tokens.Image).text }];
    case "checkbox":
      return [];
    default:
      return [{ type: "text", text: token.raw }];
  }
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

/** The common character references; an unknown or out-of-range one stays as written. */
function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (match, name: string) => {
    if (name[0] !== "#") return NAMED_ENTITIES[name] ?? match;
    const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}
