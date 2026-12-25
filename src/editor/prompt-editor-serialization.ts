import * as z from "zod/mini";
import type { ComposerMention } from "@get-bb/plugin-sdk/app";
import type { JSONContent } from "@tiptap/react";
import {
  Fragment,
  Slice,
  type Node as ProseMirrorNode,
  type Schema,
} from "@tiptap/pm/model";
import type { Selection } from "@tiptap/pm/state";
import {
  compareMentions,
  mentionTarget,
  mentionTargetSchema,
  shiftMention,
  type MentionTarget,
} from "./composer-mentions";
import { recallDocument } from "./markdown/doc-cache";
import { getEditorMode } from "./markdown/mode";
import { parseMarkdown } from "./markdown/parse";
import { serializeMarkdown } from "./markdown/serialize";

export interface PromptEditorValue {
  text: string;
  mentions: ComposerMention[];
}

export interface PromptEditorOffsetSegment {
  textFrom: number;
  textTo: number;
  docFrom: number;
  docTo: number;
  kind: "text" | "mention";
}

interface PromptEditorSerialization extends PromptEditorValue {
  offsetMapping: PromptEditorOffsetSegment[];
}

interface PromptEditorContentValue {
  text: string;
  mentions: readonly ComposerMention[];
}

export interface PromptEditorMentionAttrs {
  mention: MentionTarget;
  serializedText: string;
}

const promptEditorMentionAttrsSchema = z.object({
  mention: mentionTargetSchema,
  serializedText: z.string().check(z.minLength(1)),
});

const parsedMentionAttrs = new WeakMap<
  ProseMirrorNode["attrs"],
  PromptEditorMentionAttrs | null
>();

export function parsePromptEditorMentionAttrs(
  attrs: ProseMirrorNode["attrs"],
): PromptEditorMentionAttrs | null {
  const cached = parsedMentionAttrs.get(attrs);
  if (cached !== undefined) return cached;
  const result = promptEditorMentionAttrsSchema.safeParse(attrs);
  const parsed = result.success ? result.data : null;
  parsedMentionAttrs.set(attrs, parsed);
  return parsed;
}

function splitTextContent(text: string): JSONContent[] {
  if (text.length === 0) {
    return [];
  }

  const nodes: JSONContent[] = [];
  const parts = text.split("\n");
  for (const [index, part] of parts.entries()) {
    if (index > 0) {
      nodes.push({ type: "hardBreak" });
    }
    if (part.length > 0) {
      nodes.push({ type: "text", text: part });
    }
  }
  return nodes;
}

function normalizeMentions(value: PromptEditorContentValue): ComposerMention[] {
  return value.mentions
    .filter(
      (mention) =>
        mention.from >= 0 &&
        mention.to > mention.from &&
        mention.to <= value.text.length,
    )
    .sort(compareMentions);
}

/**
 * The editor document for a draft. The visual mode reads Markdown (or the
 * document this editor last produced for the same text); the source mode
 * shows the Markdown itself, one paragraph per line.
 */
export function promptEditorContentFromValue(
  value: PromptEditorContentValue,
): JSONContent {
  if (getEditorMode() === "source") return plainContentFromValue(value);
  return (
    recallDocument(value.text, value.mentions) ??
    parseMarkdown(value.text, value.mentions)
  );
}

export function plainContentFromValue(
  value: PromptEditorContentValue,
): JSONContent {
  const lines = value.text.split("\n");
  const mentions = normalizeMentions(value);
  const blocks: JSONContent[] = [];
  let offset = 0;
  for (const line of lines) {
    const end = offset + line.length;
    const content = promptEditorInlineContentFromValue({
      text: line,
      mentions: mentions.flatMap((mention) =>
        mention.from >= offset && mention.to <= end
          ? [shiftMention(mention, -offset)]
          : [],
      ),
    });
    blocks.push(
      content.length > 0
        ? { type: "paragraph", content }
        : { type: "paragraph" },
    );
    offset = end + 1;
  }
  return { type: "doc", content: blocks };
}

export function promptEditorInlineContentFromValue(
  value: PromptEditorContentValue,
): JSONContent[] {
  const content: JSONContent[] = [];
  let cursor = 0;

  for (const mention of normalizeMentions(value)) {
    if (mention.from < cursor) {
      continue;
    }
    content.push(...splitTextContent(value.text.slice(cursor, mention.from)));
    content.push({
      type: "mention",
      attrs: {
        mention: mentionTarget(mention),
        serializedText: value.text.slice(mention.from, mention.to),
      } satisfies PromptEditorMentionAttrs,
    });
    cursor = mention.to;
  }

  content.push(...splitTextContent(value.text.slice(cursor)));

  return content;
}

export function promptEditorSerializationFromDoc(
  doc: ProseMirrorNode,
): PromptEditorSerialization {
  return serializeMarkdown(doc, parsePromptEditorMentionAttrs);
}

export function promptEditorValueFromDoc(
  doc: ProseMirrorNode,
): PromptEditorValue {
  const { text, mentions } = promptEditorSerializationFromDoc(doc);
  return { text, mentions };
}

export function promptEditorValueFromSlice(
  slice: Slice,
  schema: Schema,
): PromptEditorValue {
  const doc = schema.topNodeType.createAndFill(null, slice.content);
  if (doc) {
    return promptEditorValueFromDoc(doc);
  }

  return {
    text: slice.content.textBetween(0, slice.content.size, "\n"),
    mentions: [],
  };
}

function selectionCoversWholeLines({ $from, $to }: Selection): boolean {
  const startsLine =
    $from.parentOffset === 0 || $from.nodeBefore?.type.name === "hardBreak";
  const endsLine =
    $to.parentOffset === $to.parent.content.size ||
    $to.nodeAfter?.type.name === "hardBreak";
  return startsLine && endsLine;
}

/**
 * Select all takes whole blocks, unlike a selection made with the mouse. The
 * paragraphs at its edges would then be pasted as lines of their own, with
 * line breaks nobody selected. Open, they join the text around the cursor.
 */
function openEdgeParagraphs(slice: Slice): Slice {
  const { content, openStart, openEnd } = slice;
  const opens = (node: ProseMirrorNode | null) =>
    node?.type.name === "paragraph" ? 1 : 0;
  return new Slice(
    content,
    openStart || opens(content.firstChild),
    openEnd || opens(content.lastChild),
  );
}

export function promptEditorCopiedSlice(
  slice: Slice,
  selection: Selection,
): Slice {
  if (selectionCoversWholeLines(selection)) {
    return openEdgeParagraphs(slice);
  }

  const schema = selection.$from.doc.type.schema;
  let { content, openStart, openEnd } = slice;
  let result = slice;
  while (openStart > 0 && openEnd > 0 && content.childCount === 1) {
    const ancestor = content.firstChild!;
    if (ancestor.isTextblock) {
      return new Slice(
        Fragment.from(schema.nodes.paragraph!.create(null, ancestor.content)),
        1,
        1,
      );
    }
    content = ancestor.content;
    openStart -= 1;
    openEnd -= 1;
    if (schema.topNodeType.validContent(content)) {
      result = new Slice(content, openStart, openEnd);
    }
  }
  return result;
}

export function promptEditorClipboardTextFromSlice(
  slice: Slice,
  schema: Schema,
): string {
  return promptEditorValueFromSlice(slice, schema).text;
}
