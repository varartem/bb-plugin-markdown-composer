import { Extension, type Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Fragment, Slice, type Schema } from "@tiptap/pm/model";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { parseMarkdown } from "./parse";

const FENCE = /^\s{0,3}(```|~~~)/mu;
const HEADING = /^\s{0,3}#{1,6}\s+\S/mu;
const BULLET = /^\s*[-*+]\s+\S/gmu;
const ORDERED = /^\s*\d{1,3}[.)]\s+\S/gmu;
const TASK = /^\s*[-*+]\s+\[[ xX]\]\s/mu;
const QUOTE = /^\s{0,3}>\s?\S/mu;
const TABLE_DELIMITER = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/mu;
const STRONG = /(\*\*|__)(?=\S)[^\n]*?\S\1/u;
const LINK = /\[[^\]\n]+\]\((?:https?:\/\/|mailto:|\/|\.)[^)\s]*\)/u;
const INLINE_CODE = /(^|[^`])`[^`\n]+`(?!`)/u;
const CODE_LINE = /[;{}]\s*$|^\s*(?:def|class|import|from|function|const|let|var|return|if|for|while)\b/u;

/**
 * Whether pasted plain text reads as Markdown worth formatting. Code and
 * ordinary prose stay literal: a single `# comment` line in a shell snippet
 * must not turn into a heading.
 */
export function looksLikeMarkdown(text: string): boolean {
  if (FENCE.test(text) || TABLE_DELIMITER.test(text) || TASK.test(text)) {
    return true;
  }
  const lines = text.split("\n");
  const nonEmpty = lines.filter((line) => line.trim().length > 0);
  const codeLines = nonEmpty.filter((line) => CODE_LINE.test(line)).length;
  if (nonEmpty.length > 0 && codeLines / nonEmpty.length > 0.3) return false;

  let signals = 0;
  if (HEADING.test(text)) signals += 1;
  if ((text.match(BULLET) ?? []).length >= 2) signals += 1;
  if ((text.match(ORDERED) ?? []).length >= 2) signals += 1;
  if (QUOTE.test(text)) signals += 1;
  if (STRONG.test(text)) signals += 1;
  if (LINK.test(text)) signals += 1;
  if (INLINE_CODE.test(text)) signals += 1;
  // One construct is enough in a short snippet, a long text needs two.
  return signals >= (nonEmpty.length > 6 ? 2 : 1);
}

function sliceFromDoc(schema: Schema, json: ReturnType<typeof parseMarkdown>) {
  const doc = schema.nodeFromJSON(json);
  let content = doc.content;
  // Drop the empty paragraphs the parser keeps for leading/trailing newlines.
  while (
    content.childCount > 1 &&
    content.lastChild?.type.name === "paragraph" &&
    content.lastChild.content.size === 0
  ) {
    content = content.cut(0, content.size - content.lastChild.nodeSize);
  }
  while (
    content.childCount > 1 &&
    content.firstChild?.type.name === "paragraph" &&
    content.firstChild.content.size === 0
  ) {
    content = content.cut(content.firstChild.nodeSize);
  }
  return new Slice(content, Slice.maxOpen(content).openStart, Slice.maxOpen(content).openEnd);
}

function plainSlice(schema: Schema, text: string): Slice {
  const paragraph = schema.nodes.paragraph!;
  const lines = text.split("\n");
  const content = Fragment.from(
    lines.map((line) =>
      paragraph.create(null, line.length > 0 ? schema.text(line) : null),
    ),
  );
  return new Slice(content, 1, 1);
}

interface PendingFormat {
  from: number;
  to: number;
  formatted: Slice;
  decorate: (transaction: Transaction) => Transaction;
}

const markdownPasteKey = new PluginKey<undefined>("markdownPaste");

/**
 * Replaces the literal text of a Markdown paste with its formatted form. The
 * replacement is appended to the paste, so the page is drawn once, and closes
 * the history group, so it stays an undo step of its own.
 */
export const MarkdownPasteExtension = Extension.create({
  name: "markdownPaste",
  // Ahead of autolink and the others that react to the pasted text.
  priority: 1_000,
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: markdownPasteKey,
        appendTransaction(transactions, _oldState, newState) {
          const index = transactions.findIndex((transaction) =>
            transaction.getMeta(markdownPasteKey),
          );
          const paste: PendingFormat | undefined =
            transactions[index]?.getMeta(markdownPasteKey);
          if (!paste) return null;
          let { from, to } = paste;
          for (const later of transactions.slice(index + 1)) {
            from = later.mapping.map(from, -1);
            to = later.mapping.map(to);
          }
          return paste
            .decorate(
              closeHistory(newState.tr)
                .replaceRange(from, to, paste.formatted)
                .setMeta("uiEvent", "paste"),
            )
            .scrollIntoView();
        },
      }),
    ];
  },
});

/**
 * Pastes Markdown in two undo steps: the literal text first, then its
 * formatted form, so one Cmd+Z returns exactly what was on the clipboard.
 */
export function pasteMarkdown(
  editor: Editor,
  text: string,
  decorate: (transaction: Transaction) => Transaction,
): void {
  const { view } = editor;
  const schema = view.state.schema;
  const formatted = sliceFromDoc(schema, parseMarkdown(text, []));

  const start = view.state.selection.from;
  const literal = view.state.tr.replaceSelection(plainSlice(schema, text));
  const pending: PendingFormat = {
    from: literal.mapping.map(start, -1),
    to: literal.selection.from,
    formatted,
    decorate,
  };
  view.dispatch(
    decorate(literal.setMeta("uiEvent", "paste"))
      .setMeta(markdownPasteKey, pending)
      .scrollIntoView(),
  );
}

/** A plain-text paste, one paragraph per line, without any formatting. */
export function pastePlainText(
  editor: Editor,
  text: string,
  decorate: (transaction: Transaction) => Transaction,
): void {
  const { view } = editor;
  const tr = view.state.tr.replaceSelection(plainSlice(view.state.schema, text));
  view.dispatch(decorate(tr.setMeta("uiEvent", "paste")).scrollIntoView());
}

/** Code copied from VS Code arrives with its language; paste it as a code block. */
export function vscodeLanguage(clipboard: DataTransfer | null): string | null {
  const data = clipboard?.getData("vscode-editor-data");
  if (!data) return null;
  try {
    const parsed: unknown = JSON.parse(data);
    if (
      parsed !== null &&
      typeof parsed === "object" &&
      "mode" in parsed &&
      typeof parsed.mode === "string"
    ) {
      return parsed.mode === "plaintext" ? "" : parsed.mode;
    }
  } catch {
    return null;
  }
  return null;
}

export function pasteCodeBlock(
  editor: Editor,
  text: string,
  language: string,
  decorate: (transaction: Transaction) => Transaction,
): void {
  const { view } = editor;
  const { schema } = view.state;
  const codeBlock = schema.nodes.codeBlock;
  if (!codeBlock) {
    pastePlainText(editor, text, decorate);
    return;
  }
  const { $from } = view.state.selection;
  if ($from.parent.type === codeBlock || !text.includes("\n")) {
    view.dispatch(
      decorate(view.state.tr.insertText(text).setMeta("uiEvent", "paste")),
    );
    return;
  }
  const node = codeBlock.create(
    { language: language || null },
    text.length > 0 ? schema.text(text.replace(/\n+$/u, "")) : null,
  );
  const tr = view.state.tr.replaceSelection(new Slice(Fragment.from(node), 0, 0));
  view.dispatch(decorate(tr.setMeta("uiEvent", "paste")).scrollIntoView());
}
