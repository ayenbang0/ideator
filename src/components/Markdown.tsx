/** Agent-written Markdown drawn as interface elements: lists, checkboxes, tables, emphasis. */
import { memo, type ReactElement, type ReactNode } from "react";
import { parseMarkdown, type Block, type Inline, type ListItem } from "@/lib/markdown";

function drawInline(node: Inline, key: number): ReactNode {
  switch (node.type) {
    case "text":
      return node.text;
    case "code":
      return (
        <code key={key} className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[0.9em]">
          {node.text}
        </code>
      );
    case "strong":
      return <strong key={key}>{node.children.map(drawInline)}</strong>;
    case "em":
      return <em key={key}>{node.children.map(drawInline)}</em>;
    case "del":
      return <del key={key}>{node.children.map(drawInline)}</del>;
    case "break":
      return <br key={key} />;
  }
}

function drawItem(item: ListItem, key: number): ReactElement {
  if (item.checked === null) return <li key={key}>{item.children.map(drawBlock)}</li>;
  return (
    <li key={key} className="flex list-none items-start gap-2">
      <input
        type="checkbox"
        checked={item.checked}
        disabled
        aria-label={item.checked ? "Done" : "Not done"}
        className="mt-1 size-4 shrink-0 accent-accent"
      />
      <div className="min-w-0 flex-1">{item.children.map(drawBlock)}</div>
    </li>
  );
}

function drawBlock(node: Block, key: number): ReactElement {
  switch (node.type) {
    case "paragraph":
      return (
        <p key={key} className="max-w-prose">
          {node.children.map(drawInline)}
        </p>
      );
    case "heading":
      // Not an h1-h6: the model's text must not reorder the page's heading outline.
      return (
        <p key={key} className="font-semibold">
          {node.children.map(drawInline)}
        </p>
      );
    case "list":
      return node.ordered ? (
        <ol key={key} start={node.start} className="max-w-prose list-decimal pl-5">
          {node.items.map(drawItem)}
        </ol>
      ) : (
        <ul key={key} className="max-w-prose list-disc pl-5">
          {node.items.map(drawItem)}
        </ul>
      );
    case "table":
      return (
        <div
          key={key}
          role="region"
          aria-label="Table"
          tabIndex={0}
          className="max-w-full overflow-x-auto rounded-[4px] border border-border focus-visible:outline-2 focus-visible:outline-accent"
        >
          <table className="w-full border-collapse text-left text-sm [overflow-wrap:normal]">
            <thead className="bg-surface-2">
              <tr>
                {node.header.map((cell, i) => (
                  <th key={i} scope="col" className="min-w-24 px-3 py-2 font-semibold">
                    {cell.map(drawInline)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {node.rows.map((row, r) => (
                <tr key={r} className="border-t border-border">
                  {row.map((cell, c) => (
                    <td key={c} className="min-w-24 px-3 py-2 align-top">
                      {cell.map(drawInline)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "quote":
      return (
        <blockquote key={key} className="border-l border-border pl-3">
          {node.children.map(drawBlock)}
        </blockquote>
      );
    case "code":
      return (
        <pre
          key={key}
          tabIndex={0}
          className="max-w-full overflow-x-auto rounded-[4px] bg-surface-2 p-3 font-mono text-sm focus-visible:outline-2 focus-visible:outline-accent"
        >
          {node.text}
        </pre>
      );
    case "rule":
      return <hr key={key} className="border-border" />;
  }
}

/** @precondition `source` is untrusted text; nothing in it becomes HTML or a link. */
export const Markdown = memo(function Markdown({ source, className = "" }: { source: string; className?: string }) {
  return (
    <div className={`flex min-w-0 flex-col gap-2 [overflow-wrap:anywhere] ${className}`}>
      {parseMarkdown(source).map(drawBlock)}
    </div>
  );
});
