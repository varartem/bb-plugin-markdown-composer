import type { ComposerMention } from "@get-bb/plugin-sdk/app";
import type { Mark, Node as ProseMirrorNode } from "@tiptap/pm/model";
import { mentionInRange } from "../composer-mentions";
import type { PromptEditorMentionAttrs } from "../prompt-editor-serialization";

export interface MarkdownOffsetSegment {
  textFrom: number;
  textTo: number;
  docFrom: number;
  docTo: number;
  kind: "text" | "mention";
}

export interface MarkdownSerialization {
  text: string;
  mentions: ComposerMention[];
  offsetMapping: MarkdownOffsetSegment[];
}

type ParseMentionAttrs = (
  attrs: ProseMirrorNode["attrs"],
) => PromptEditorMentionAttrs | null;

/** Blocks after which a following paragraph would lazily continue them. */
const LAZY_CONTAINERS = new Set([
  "bulletList",
  "orderedList",
  "taskList",
  "blockquote",
  "table",
]);
const WORD_CHARACTER_AT_START = /^[\p{L}\p{N}]/u;
const WORD_CHARACTER_AT_END = /[\p{L}\p{N}]$/u;

/**
 * Writes Markdown while tracking per-line container prefixes ("> ", list
 * indentation), so mention ranges and offset segments are recorded at their
 * final position instead of being shifted afterwards.
 */
class MarkdownWriter {
  out = "";
  private prefixes: string[] = [];
  private atLineStart = true;
  readonly mentions: ComposerMention[] = [];
  readonly segments: MarkdownOffsetSegment[] = [];

  constructor(private readonly parseMentionAttrs: ParseMentionAttrs) {}

  private prefix(): string {
    return this.prefixes.join("");
  }

  private ensureLine(): void {
    if (!this.atLineStart) return;
    this.out += this.prefix();
    this.atLineStart = false;
  }

  /** Text without line breaks. */
  write(text: string): number {
    if (text.length === 0) return this.out.length;
    this.ensureLine();
    const start = this.out.length;
    this.out += text;
    return start;
  }

  newline(): void {
    // A blank line inside a container keeps the container's marker (">") but
    // never trailing indentation.
    if (this.atLineStart) this.out += this.prefix().trimEnd();
    this.out += "\n";
    this.atLineStart = true;
  }

  segment(
    text: string,
    docFrom: number,
    docTo: number,
    kind: MarkdownOffsetSegment["kind"],
  ): number {
    const start = this.write(text);
    this.segments.push({
      textFrom: start,
      textTo: this.out.length,
      docFrom,
      docTo,
      kind,
    });
    return start;
  }

  /** Runs `body` with `first` on the current line and `rest` on later ones. */
  withPrefix(first: string, rest: string, body: () => void): void {
    this.ensureLine();
    this.out += first;
    this.prefixes.push(rest);
    try {
      body();
    } finally {
      this.prefixes.pop();
    }
  }

  mention(node: ProseMirrorNode, pos: number): void {
    const attrs = this.parseMentionAttrs(node.attrs);
    if (!attrs) return;
    const start = this.segment(
      attrs.serializedText,
      pos,
      pos + node.nodeSize,
      "mention",
    );
    this.mentions.push(mentionInRange(attrs.mention, start, this.out.length));
  }
}

interface InlineContext {
  /** What a hard break becomes in this block. */
  hardBreak: "newline" | "space";
  /** Table cells escape their column separator. */
  escapePipes: boolean;
}

function longestRun(text: string, char: string): number {
  let longest = 0;
  let current = 0;
  for (const value of text) {
    current = value === char ? current + 1 : 0;
    if (current > longest) longest = current;
  }
  return longest;
}

function isEmptyParagraph(node: ProseMirrorNode): boolean {
  return node.type.name === "paragraph" && node.content.size === 0;
}

function isBareAutolink(text: string, href: string): boolean {
  return (
    text === href ||
    `http://${text}` === href ||
    `https://${text}` === href ||
    `mailto:${text}` === href
  );
}

function linkDestination(href: string): string {
  return /[\s()<>]/u.test(href) ? `<${href.replace(/[<>]/gu, "")}>` : href;
}

function markOpen(mark: Mark): string {
  switch (mark.type.name) {
    case "bold":
      return mark.attrs.marker === "_" ? "__" : "**";
    case "italic":
      return mark.attrs.marker === "_" ? "_" : "*";
    case "strike":
      return "~~";
    case "link":
      return "[";
    default:
      return "";
  }
}

function markClose(mark: Mark): string {
  if (mark.type.name === "link") {
    const title =
      typeof mark.attrs.title === "string" && mark.attrs.title.length > 0
        ? ` "${mark.attrs.title.replace(/"/gu, '\\"')}"`
        : "";
    return `](${linkDestination(String(mark.attrs.href ?? ""))}${title})`;
  }
  return markOpen(mark);
}

/** Marks other than inline code, which is written around each text run. */
function outerMarks(node: ProseMirrorNode): readonly Mark[] {
  return node.marks.filter((mark) => mark.type.name !== "code");
}

function writeInline(
  writer: MarkdownWriter,
  parent: ProseMirrorNode,
  contentStart: number,
  context: InlineContext,
): void {
  const children: { node: ProseMirrorNode; pos: number }[] = [];
  parent.forEach((node, offset) => {
    children.push({ node, pos: contentStart + offset });
  });

  // Open marks, outermost first; `bare` links are autolinks written as text.
  const stack: { mark: Mark; bare: boolean }[] = [];
  let previous: ProseMirrorNode | null = null;

  const closeTo = (depth: number) => {
    while (stack.length > depth) {
      const { mark, bare } = stack.pop()!;
      if (!bare) writer.write(markClose(mark));
    }
  };

  for (let index = 0; index < children.length; index += 1) {
    const { node, pos } = children[index]!;

    if (node.type.name === "hardBreak") {
      if (context.hardBreak === "space") {
        writer.write(" ");
      } else {
        closeTo(0);
        writer.newline();
      }
      previous = null;
      continue;
    }

    const nodeMarks = outerMarks(node);
    let keep = 0;
    while (
      keep < stack.length &&
      nodeMarks.some((mark) => mark.eq(stack[keep]!.mark))
    ) {
      keep += 1;
    }
    closeTo(keep);
    // Open the longest-running marks outermost so they need not be closed
    // and reopened when a shorter one ends ("***a****b*").
    const runLength = (mark: Mark) => {
      let length = 0;
      for (let next = index; next < children.length; next += 1) {
        if (!children[next]!.node.marks.some((other) => other.eq(mark))) break;
        length += 1;
      }
      return length;
    };
    const marks = [
      ...stack.map((entry) => entry.mark),
      ...nodeMarks
        .filter((mark) => !stack.some((entry) => entry.mark.eq(mark)))
        .sort((left, right) => runLength(right) - runLength(left)),
    ];

    const text = node.isText ? (node.text ?? "") : "";
    const isCode = node.marks.some((mark) => mark.type.name === "code");
    let body = text;
    if (node.isText && !isCode && keep < marks.length) {
      // Delimiters must hug the text: move leading whitespace outside.
      const leading = /^\s+/u.exec(body)?.[0] ?? "";
      if (leading.length > 0 && leading.length < body.length) {
        writer.segment(leading, pos, pos + leading.length, "text");
        body = body.slice(leading.length);
      }
    }
    const bodyStart = pos + (text.length - body.length);

    for (let markIndex = keep; markIndex < marks.length; markIndex += 1) {
      const mark = marks[markIndex]!;
      let bare = false;
      if (mark.type.name === "link") {
        let runText = "";
        let simple = true;
        for (let next = index; next < children.length; next += 1) {
          const child = children[next]!.node;
          if (!child.marks.some((candidate) => candidate.eq(mark))) break;
          if (!child.isText || child.marks.length !== 1) simple = false;
          runText += child.isText ? (child.text ?? "") : "\u0000";
        }
        bare = simple && isBareAutolink(runText, String(mark.attrs.href ?? ""));
      }
      if (!bare) writer.write(markOpen(mark));
      stack.push({ mark, bare });
    }

    // Trailing whitespace goes after the delimiters that close here.
    const nextMarks =
      index + 1 < children.length &&
      children[index + 1]!.node.type.name !== "hardBreak"
        ? outerMarks(children[index + 1]!.node)
        : [];
    const closesAfter = marks.some(
      (mark) => !nextMarks.some((candidate) => candidate.eq(mark)),
    );
    let trailing = "";
    if (node.isText && !isCode && closesAfter) {
      trailing = /\s+$/u.exec(body)?.[0] ?? "";
      if (trailing.length === body.length) trailing = "";
      body = body.slice(0, body.length - trailing.length);
    }

    if (node.type.name === "mention") {
      if (
        previous !== null &&
        (previous.type.name === "mention" ||
          (previous.isText && WORD_CHARACTER_AT_END.test(previous.text ?? "")))
      ) {
        writer.write(" ");
      }
      writer.mention(node, pos);
    } else if (node.isText) {
      if (
        previous?.type.name === "mention" &&
        WORD_CHARACTER_AT_START.test(text)
      ) {
        writer.write(" ");
      }
      let value = body;
      if (context.escapePipes) value = value.replace(/\|/gu, "\\|");
      if (isCode) {
        const fence = "`".repeat(longestRun(value, "`") + 1);
        const pad =
          value.startsWith("`") ||
          value.endsWith("`") ||
          (/^ .* $/u.test(value) && value.trim().length > 0)
            ? " "
            : "";
        writer.write(fence + pad);
        writer.segment(value, bodyStart, bodyStart + body.length, "text");
        writer.write(pad + fence);
      } else if (value.length > 0) {
        if (value.length === body.length) {
          writer.segment(value, bodyStart, bodyStart + body.length, "text");
        } else {
          writer.write(value);
        }
      }
    } else {
      // Unknown inline leaf: keep its text.
      writer.write(node.textContent);
    }

    if (trailing.length > 0) {
      let depth = 0;
      while (
        depth < stack.length &&
        nextMarks.some((candidate) => candidate.eq(stack[depth]!.mark))
      ) {
        depth += 1;
      }
      closeTo(depth);
      const trailingStart = bodyStart + body.length;
      writer.segment(
        trailing,
        trailingStart,
        trailingStart + trailing.length,
        "text",
      );
    }
    previous = node;
  }
  closeTo(0);
}

function writeCodeBlock(
  writer: MarkdownWriter,
  node: ProseMirrorNode,
  pos: number,
): void {
  const text = node.textContent;
  let fenceLength = 3;
  for (const line of text.split("\n")) {
    const run = /^\s*(`+)/u.exec(line)?.[1]?.length ?? 0;
    if (run >= fenceLength) fenceLength = run + 1;
  }
  const fence = "`".repeat(fenceLength);
  const language =
    typeof node.attrs.language === "string" ? node.attrs.language : "";
  writer.write(fence + language);
  writer.newline();
  let offset = pos + 1;
  for (const line of text.length > 0 ? text.split("\n") : []) {
    writer.segment(line, offset, offset + line.length, "text");
    writer.newline();
    offset += line.length + 1;
  }
  writer.write(fence);
}

function writeTable(
  writer: MarkdownWriter,
  node: ProseMirrorNode,
  pos: number,
): void {
  let rowIndex = 0;
  let columns = 0;
  node.forEach((row, rowOffset) => {
    const rowPos = pos + 1 + rowOffset;
    if (rowIndex > 0) writer.newline();
    writer.write("|");
    let cellCount = 0;
    row.forEach((cell, cellOffset) => {
      const cellPos = rowPos + 1 + cellOffset;
      writer.write(" ");
      let first = true;
      cell.forEach((block, blockOffset) => {
        if (!first) writer.write(" ");
        first = false;
        if (block.isTextblock) {
          writeInline(writer, block, cellPos + 1 + blockOffset + 1, {
            hardBreak: "space",
            escapePipes: true,
          });
        } else {
          writer.write(block.textContent.replace(/\|/gu, "\\|"));
        }
      });
      writer.write(" |");
      cellCount += 1;
    });
    if (rowIndex === 0) {
      columns = Math.max(cellCount, 1);
      writer.newline();
      writer.write(`|${" --- |".repeat(columns)}`);
    }
    rowIndex += 1;
  });
}

function writeList(
  writer: MarkdownWriter,
  node: ProseMirrorNode,
  pos: number,
): void {
  const start =
    typeof node.attrs.start === "number" && Number.isFinite(node.attrs.start)
      ? node.attrs.start
      : 1;
  let index = 0;
  node.forEach((item, itemOffset) => {
    if (index > 0) writer.newline();
    let marker: string;
    if (node.type.name === "orderedList") marker = `${start + index}. `;
    else if (node.type.name === "taskList")
      marker = `- [${item.attrs.checked ? "x" : " "}] `;
    else marker = "- ";
    // Task items nest under the "- " marker, like GitHub renders them.
    const indent = " ".repeat(node.type.name === "taskList" ? 2 : marker.length);
    writer.withPrefix(marker, indent, () => {
      writeBlocks(writer, item, pos + 1 + itemOffset + 1, true);
    });
    index += 1;
  });
}

function writeBlock(
  writer: MarkdownWriter,
  node: ProseMirrorNode,
  pos: number,
): void {
  switch (node.type.name) {
    case "paragraph":
      writeInline(writer, node, pos + 1, {
        hardBreak: "newline",
        escapePipes: false,
      });
      return;
    case "heading": {
      const level = Math.min(Math.max(Number(node.attrs.level) || 1, 1), 6);
      writer.write("#".repeat(level) + (node.content.size > 0 ? " " : ""));
      writeInline(writer, node, pos + 1, {
        hardBreak: "space",
        escapePipes: false,
      });
      return;
    }
    case "blockquote":
      writer.withPrefix("> ", "> ", () => {
        writeBlocks(writer, node, pos + 1, false);
      });
      return;
    case "bulletList":
    case "orderedList":
    case "taskList":
      writeList(writer, node, pos);
      return;
    case "codeBlock":
      writeCodeBlock(writer, node, pos);
      return;
    case "horizontalRule":
      writer.write("---");
      return;
    case "table":
      writeTable(writer, node, pos);
      return;
    default:
      if (node.isTextblock) {
        writeInline(writer, node, pos + 1, {
          hardBreak: "newline",
          escapePipes: false,
        });
      } else {
        writeBlocks(writer, node, pos + 1, false);
      }
  }
}

/**
 * Separator rules (mirrored by the parser): consecutive paragraphs are
 * separate lines; any other block pair gets a blank line, except inside list
 * items, which stay tight unless a paragraph would continue a container.
 * Each empty paragraph between two blocks adds one more blank line.
 */
export function blockSeparator(
  previous: string,
  next: string,
  emptyParagraphs: number,
  tight: boolean,
): string {
  const lazy = next === "paragraph" && LAZY_CONTAINERS.has(previous);
  const base =
    previous === "paragraph" && next === "paragraph"
      ? 1
      : tight && !lazy
        ? 1
        : 2;
  return "\n".repeat(base + emptyParagraphs);
}

function writeBlocks(
  writer: MarkdownWriter,
  parent: ProseMirrorNode,
  contentStart: number,
  tight: boolean,
): void {
  let previous: string | null = null;
  let empties = 0;
  let leading = 0;
  const isDoc = parent.type.name === "doc";
  parent.forEach((child, offset) => {
    if (isEmptyParagraph(child) && parent.childCount > 1) {
      if (previous === null) leading += 1;
      else empties += 1;
      return;
    }
    if (previous === null) {
      if (isDoc) for (let i = 0; i < leading; i += 1) writer.newline();
    } else {
      const separator = blockSeparator(previous, child.type.name, empties, tight);
      for (let i = 0; i < separator.length; i += 1) writer.newline();
    }
    empties = 0;
    writeBlock(writer, child, contentStart + offset);
    previous = child.type.name;
  });
  // Trailing empty lines are dropped: they never matter to the agent.
}

export function serializeMarkdown(
  doc: ProseMirrorNode,
  parseMentionAttrs: ParseMentionAttrs,
): MarkdownSerialization {
  const writer = new MarkdownWriter(parseMentionAttrs);
  writeBlocks(writer, doc, 0, false);
  return {
    text: writer.out,
    mentions: writer.mentions,
    offsetMapping: writer.segments,
  };
}
