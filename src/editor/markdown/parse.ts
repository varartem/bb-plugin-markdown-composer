import type { ComposerMention } from "@get-bb/plugin-sdk/app";
import type { JSONContent } from "@tiptap/core";
import type {
  Nodes as MdastNode,
  Parent as MdastParent,
  PhrasingContent,
  RootContent,
} from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmAutolinkLiteralFromMarkdown } from "mdast-util-gfm-autolink-literal";
import { gfmStrikethroughFromMarkdown } from "mdast-util-gfm-strikethrough";
import { gfmTableFromMarkdown } from "mdast-util-gfm-table";
import { gfmTaskListItemFromMarkdown } from "mdast-util-gfm-task-list-item";
import { gfmAutolinkLiteral } from "micromark-extension-gfm-autolink-literal";
import { gfmStrikethrough } from "micromark-extension-gfm-strikethrough";
import { gfmTable } from "micromark-extension-gfm-table";
import { gfmTaskListItem } from "micromark-extension-gfm-task-list-item";
import { compareMentions, mentionTarget } from "../composer-mentions";

/**
 * Markdown as a prompt dialect: text is literal wherever plain Markdown would
 * rewrite it. Backslash escapes, entities, raw HTML (`<context>` tags in
 * prompts), `<url>` autolinks and reference definitions stay as typed, so a
 * regex like `\d+\.` or an XML-tagged prompt round-trips unchanged.
 */
const DISABLED_CONSTRUCTS = {
  disable: {
    null: [
      "characterEscape",
      "characterReference",
      "htmlFlow",
      "htmlText",
      "autolink",
      "definition",
    ],
  },
};

const MICROMARK_EXTENSIONS = [
  gfmAutolinkLiteral(),
  gfmStrikethrough({ singleTilde: false }),
  gfmTable(),
  gfmTaskListItem(),
  DISABLED_CONSTRUCTS,
];
const MDAST_EXTENSIONS = [
  gfmAutolinkLiteralFromMarkdown(),
  gfmStrikethroughFromMarkdown(),
  gfmTableFromMarkdown(),
  gfmTaskListItemFromMarkdown(),
];

/** Mentions travel through the parser as private-use placeholder characters. */
const PLACEHOLDER_BASE = 0xe000;
const PLACEHOLDER_LIMIT = 0x1900;

interface MentionSlot {
  mention: ComposerMention;
  text: string;
}

interface ParseState {
  source: string;
  slots: MentionSlot[];
}

type Marks = NonNullable<JSONContent["marks"]>;

interface InlineOptions {
  /** Unescape `\|` in table cells, which the table syntax requires. */
  unescapePipes: boolean;
}

function substituteMentions(
  text: string,
  mentions: readonly ComposerMention[],
): ParseState {
  const slots: MentionSlot[] = [];
  let source = "";
  let cursor = 0;
  const ordered = mentions
    .filter(
      (mention) =>
        mention.from >= 0 &&
        mention.to > mention.from &&
        mention.to <= text.length,
    )
    .sort(compareMentions);
  for (const mention of ordered) {
    if (mention.from < cursor || slots.length >= PLACEHOLDER_LIMIT) continue;
    source += text.slice(cursor, mention.from);
    source += String.fromCharCode(PLACEHOLDER_BASE + slots.length);
    slots.push({ mention, text: text.slice(mention.from, mention.to) });
    cursor = mention.to;
  }
  source += text.slice(cursor);
  return { source, slots };
}

function slotIndex(state: ParseState, code: number): number {
  const index = code - PLACEHOLDER_BASE;
  return index >= 0 && index < state.slots.length ? index : -1;
}

/** Replaces placeholders with the mentions' text, for code-only contexts. */
function restoreText(state: ParseState, value: string): string {
  if (state.slots.length === 0) return value;
  let result = "";
  for (const char of value) {
    const index = slotIndex(state, char.charCodeAt(0));
    result += index === -1 ? char : state.slots[index]!.text;
  }
  return result;
}

function textNodes(
  state: ParseState,
  value: string,
  marks: Marks,
): JSONContent[] {
  const nodes: JSONContent[] = [];
  let buffer = "";
  const flush = () => {
    if (buffer.length === 0) return;
    nodes.push({
      type: "text",
      text: buffer,
      ...(marks.length > 0 ? { marks } : {}),
    });
    buffer = "";
  };
  for (const char of value) {
    const index = slotIndex(state, char.charCodeAt(0));
    if (index === -1) {
      buffer += char;
      continue;
    }
    flush();
    const slot = state.slots[index]!;
    nodes.push({
      type: "mention",
      attrs: { mention: mentionTarget(slot.mention), serializedText: slot.text },
      ...(marks.length > 0 ? { marks } : {}),
    });
  }
  flush();
  return nodes;
}

function sourceSlice(state: ParseState, node: MdastNode): string {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined) return "";
  return state.source.slice(start, end);
}

function delimiterMarker(state: ParseState, node: MdastNode): "*" | "_" {
  const start = node.position?.start.offset;
  return start !== undefined && state.source[start] === "_" ? "_" : "*";
}

function inlineContent(
  state: ParseState,
  children: readonly PhrasingContent[],
  marks: Marks,
  options: InlineOptions,
): JSONContent[] {
  const content: JSONContent[] = [];
  for (const child of children) {
    switch (child.type) {
      case "text": {
        const value = options.unescapePipes
          ? child.value.replace(/\\\|/gu, "|")
          : child.value;
        content.push(...textNodes(state, value, marks));
        break;
      }
      case "strong":
        content.push(
          ...inlineContent(
            state,
            child.children,
            [
              ...marks,
              { type: "bold", attrs: { marker: delimiterMarker(state, child) } },
            ],
            options,
          ),
        );
        break;
      case "emphasis":
        content.push(
          ...inlineContent(
            state,
            child.children,
            [
              ...marks,
              {
                type: "italic",
                attrs: { marker: delimiterMarker(state, child) },
              },
            ],
            options,
          ),
        );
        break;
      case "delete":
        content.push(
          ...inlineContent(
            state,
            child.children,
            [...marks, { type: "strike" }],
            options,
          ),
        );
        break;
      case "inlineCode": {
        const value = options.unescapePipes
          ? child.value.replace(/\\\|/gu, "|")
          : child.value;
        content.push(...textNodes(state, value, [...marks, { type: "code" }]));
        break;
      }
      case "link":
        content.push(
          ...inlineContent(
            state,
            child.children,
            [
              ...marks,
              {
                type: "link",
                attrs: {
                  href: restoreText(state, child.url),
                  ...(child.title ? { title: child.title } : {}),
                },
              },
            ],
            options,
          ),
        );
        break;
      case "break":
        content.push({ type: "hardBreak" });
        break;
      default:
        // Images and anything else stay as the Markdown the user wrote.
        content.push(...textNodes(state, sourceSlice(state, child), marks));
    }
  }
  return content;
}

/** Splits inline content at soft line breaks ("\n" inside text). */
function splitLines(content: readonly JSONContent[]): JSONContent[][] {
  const lines: JSONContent[][] = [[]];
  for (const node of content) {
    if (node.type === "hardBreak") {
      lines.push([]);
      continue;
    }
    if (node.type !== "text" || !node.text?.includes("\n")) {
      lines[lines.length - 1]!.push(node);
      continue;
    }
    const parts = node.text.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part.length > 0) lines[lines.length - 1]!.push({ ...node, text: part });
    });
  }
  return lines;
}

function joinLines(lines: readonly JSONContent[][], separator: "break" | "space") {
  const content: JSONContent[] = [];
  lines.forEach((line, index) => {
    if (index > 0) {
      if (separator === "break") content.push({ type: "hardBreak" });
      else content.push({ type: "text", text: " " });
    }
    content.push(...line);
  });
  return mergeAdjacentText(content);
}

function mergeAdjacentText(content: JSONContent[]): JSONContent[] {
  const merged: JSONContent[] = [];
  for (const node of content) {
    const last = merged[merged.length - 1];
    if (
      last?.type === "text" &&
      node.type === "text" &&
      JSON.stringify(last.marks ?? []) === JSON.stringify(node.marks ?? [])
    ) {
      merged[merged.length - 1] = { ...last, text: `${last.text}${node.text}` };
    } else {
      merged.push(node);
    }
  }
  return merged;
}

function paragraph(content: JSONContent[]): JSONContent {
  return content.length > 0
    ? { type: "paragraph", content }
    : { type: "paragraph" };
}

function emptyParagraphs(count: number): JSONContent[] {
  return Array.from({ length: Math.max(0, count) }, () => ({
    type: "paragraph",
  }));
}

/**
 * Leading whitespace of each source line, which Markdown strips from
 * paragraphs. Restoring it keeps pasted tracebacks and indented notes intact.
 */
function lineIndents(state: ParseState, node: MdastNode): string[] {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined) return [];
  const lineStart = state.source.lastIndexOf("\n", start - 1) + 1;
  return state.source
    .slice(lineStart, end)
    .split("\n")
    .map((line) => /^[ \t]*/u.exec(line)?.[0] ?? "");
}

function withIndent(line: JSONContent[], indent: string): JSONContent[] {
  if (indent.length === 0) return line;
  const first = line[0];
  if (first?.type === "text" && !first.marks) {
    return [{ ...first, text: indent + first.text }, ...line.slice(1)];
  }
  return [{ type: "text", text: indent }, ...line];
}

type BlockContext = "doc" | "quote" | "item";

function convertParagraph(
  state: ParseState,
  node: Extract<RootContent, { type: "paragraph" }>,
  context: BlockContext,
): JSONContent[] {
  const content = inlineContent(state, node.children, [], {
    unescapePipes: false,
  });
  const lines = splitLines(content);
  if (context === "item") return [paragraph(joinLines(lines, "break"))];
  const indents = context === "doc" ? lineIndents(state, node) : [];
  return lines.map((line, index) =>
    paragraph(mergeAdjacentText(withIndent(line, indents[index] ?? ""))),
  );
}

function convertList(
  state: ParseState,
  node: Extract<RootContent, { type: "list" }>,
): JSONContent {
  const isTask = node.children.some(
    (item) => item.checked !== null && item.checked !== undefined,
  );
  const items = node.children.map((item) => {
    let content = convertBlocks(state, item, "item");
    if (content[0]?.type !== "paragraph") {
      content = [{ type: "paragraph" }, ...content];
    }
    return isTask
      ? { type: "taskItem", attrs: { checked: item.checked === true }, content }
      : { type: "listItem", content };
  });
  if (isTask) return { type: "taskList", content: items };
  if (node.ordered) {
    return {
      type: "orderedList",
      attrs: { start: node.start ?? 1 },
      content: items,
    };
  }
  return { type: "bulletList", content: items };
}

function convertTable(
  state: ParseState,
  node: Extract<RootContent, { type: "table" }>,
): JSONContent {
  return {
    type: "table",
    content: node.children.map((row, rowIndex) => ({
      type: "tableRow",
      content: row.children.map((cell) => ({
        type: rowIndex === 0 ? "tableHeader" : "tableCell",
        content: [
          paragraph(
            joinLines(
              splitLines(
                inlineContent(state, cell.children, [], { unescapePipes: true }),
              ),
              "space",
            ),
          ),
        ],
      })),
    })),
  };
}

function convertBlock(
  state: ParseState,
  node: RootContent,
  context: BlockContext,
): JSONContent[] {
  switch (node.type) {
    case "paragraph":
      return convertParagraph(state, node, context);
    case "heading":
      return [
        {
          type: "heading",
          attrs: { level: node.depth },
          content: joinLines(
            splitLines(
              inlineContent(state, node.children, [], { unescapePipes: false }),
            ),
            "space",
          ),
        },
      ];
    case "blockquote":
      return [
        {
          type: "blockquote",
          content: (() => {
            const content = convertBlocks(state, node, "quote");
            return content.length > 0 ? content : [{ type: "paragraph" }];
          })(),
        },
      ];
    case "list":
      return [convertList(state, node)];
    case "code": {
      const text = restoreText(state, node.value);
      return [
        {
          type: "codeBlock",
          attrs: { language: node.lang ?? null },
          ...(text.length > 0 ? { content: [{ type: "text", text }] } : {}),
        },
      ];
    }
    case "thematicBreak":
      return [{ type: "horizontalRule" }];
    case "table":
      return [convertTable(state, node)];
    default: {
      // Unsupported blocks keep their source, one paragraph per line.
      const source = sourceSlice(state, node);
      return source
        .split("\n")
        .map((line) => paragraph(textNodes(state, line, [])));
    }
  }
}

function blockKind(node: RootContent): string {
  switch (node.type) {
    case "paragraph":
      return "paragraph";
    case "list":
      return "bulletList";
    case "blockquote":
      return "blockquote";
    case "table":
      return "table";
    default:
      return node.type;
  }
}

/** Blank lines between two parsed blocks → empty paragraphs (see serializer). */
function emptiesBetween(
  previous: RootContent,
  next: RootContent,
  context: BlockContext,
): number {
  const previousEnd = previous.position?.end.line;
  const nextStart = next.position?.start.line;
  if (previousEnd === undefined || nextStart === undefined) return 0;
  const gap = Math.max(0, nextStart - previousEnd - 1);
  const previousKind = blockKind(previous);
  const nextKind = blockKind(next);
  if (previousKind === "paragraph" && nextKind === "paragraph") return gap;
  const lazy =
    nextKind === "paragraph" &&
    ["bulletList", "blockquote", "table"].includes(previousKind);
  if (context === "item" && !lazy) return gap;
  return Math.max(0, gap - 1);
}

function convertBlocks(
  state: ParseState,
  parent: MdastParent,
  context: BlockContext,
): JSONContent[] {
  const blocks: JSONContent[] = [];
  let previous: RootContent | null = null;
  for (const child of parent.children as RootContent[]) {
    if (previous !== null) {
      blocks.push(...emptyParagraphs(emptiesBetween(previous, child, context)));
    }
    blocks.push(...convertBlock(state, child, context));
    previous = child;
  }
  return blocks;
}

/** Parses prompt Markdown with mention ranges into an editor document. */
export function parseMarkdown(
  text: string,
  mentions: readonly ComposerMention[],
): JSONContent {
  const normalized = text.replace(/\r\n?/gu, "\n");
  const state = substituteMentions(
    normalized,
    normalized === text ? mentions : [],
  );
  const root = fromMarkdown(state.source, {
    extensions: MICROMARK_EXTENSIONS,
    mdastExtensions: MDAST_EXTENSIONS,
  });
  const children = root.children as RootContent[];
  if (children.length === 0) {
    const lines = state.source.length > 0 ? state.source.split("\n").length : 1;
    return { type: "doc", content: emptyParagraphs(lines) };
  }

  const first = children[0]!;
  const last = children[children.length - 1]!;
  const leading = Math.max(0, (first.position?.start.line ?? 1) - 1);
  const trailingText = state.source.slice(last.position?.end.offset ?? 0);
  const trailingNewlines = (trailingText.match(/\n/gu) ?? []).length;
  const trailing =
    blockKind(last) === "paragraph" ? trailingNewlines : trailingNewlines + 1;

  return {
    type: "doc",
    content: [
      ...emptyParagraphs(leading),
      ...convertBlocks(state, root, "doc"),
      ...emptyParagraphs(trailing),
    ],
  };
}
