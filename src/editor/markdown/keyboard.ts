import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode, ResolvedPos } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { isInTable, selectedRect } from "@tiptap/pm/tables";
import { FENCE_LANGUAGE } from "./input-rules";
import { getEditorMode } from "./mode";

const IS_APPLE =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad|iPod/u.test(navigator.platform || navigator.userAgent);

/** Command on Apple platforms, Control on Windows and Linux. */
export function isModKey(event: KeyboardEvent): boolean {
  return IS_APPLE
    ? event.metaKey && !event.ctrlKey
    : event.ctrlKey && !event.metaKey;
}

export const MOD_LABEL = IS_APPLE ? "⌘" : "Ctrl+";
export const SHIFT_LABEL = IS_APPLE ? "⇧" : "Shift+";
export const ALT_LABEL = IS_APPLE ? "⌥" : "Alt+";

/** Cmd/Ctrl+Shift+M switches between formatted text and Markdown source. */
export function isSourceToggleEvent(event: KeyboardEvent): boolean {
  return (
    isModKey(event) && event.shiftKey && !event.altKey && event.code === "KeyM"
  );
}

export type FormatAction =
  | "bold"
  | "italic"
  | "strike"
  | "code"
  | "link"
  | "heading1"
  | "heading2"
  | "heading3"
  | "heading4"
  | "heading5"
  | "heading6"
  | "paragraph"
  | "bulletList"
  | "orderedList"
  | "taskList"
  | "blockquote"
  | "codeBlock";

/**
 * The formatting shortcut for `event`, matched on the physical key so it
 * works with any keyboard layout (Cmd+B is Cmd+И on a Russian layout).
 */
export function formatActionForEvent(event: KeyboardEvent): FormatAction | null {
  if (!isModKey(event)) return null;
  const { code, shiftKey, altKey } = event;
  if (!shiftKey && !altKey) {
    if (code === "KeyB") return "bold";
    if (code === "KeyI") return "italic";
    if (code === "KeyE") return "code";
    if (code === "KeyK") return "link";
    return null;
  }
  if (shiftKey && !altKey) {
    if (code === "KeyX" || code === "KeyS") return "strike";
    if (code === "Digit7") return "orderedList";
    if (code === "Digit8") return "bulletList";
    if (code === "Digit9") return "taskList";
    if (code === "KeyB") return "blockquote";
    return null;
  }
  if (altKey && !shiftKey) {
    if (code === "KeyC") return "codeBlock";
    if (code === "Digit0") return "paragraph";
    const level = /^Digit([1-6])$/u.exec(code)?.[1];
    if (level) return `heading${level}` as FormatAction;
  }
  return null;
}

const SOURCE_WRAPPERS: Partial<Record<FormatAction, string>> = {
  bold: "**",
  italic: "*",
  strike: "~~",
  code: "`",
};

const SOURCE_LINE_PREFIXES: Partial<Record<FormatAction, string>> = {
  heading1: "# ",
  heading2: "## ",
  heading3: "### ",
  heading4: "#### ",
  heading5: "##### ",
  heading6: "###### ",
  bulletList: "- ",
  orderedList: "1. ",
  taskList: "- [ ] ",
  blockquote: "> ",
};

/** Formatting in source mode writes the Markdown syntax around the selection. */
function applySourceFormat(editor: Editor, action: FormatAction): boolean {
  const { state } = editor;
  const { from, to, empty } = state.selection;
  const wrapper = SOURCE_WRAPPERS[action];
  if (wrapper !== undefined) {
    const tr = state.tr.insertText(wrapper, to).insertText(wrapper, from);
    const cursor = empty ? from + wrapper.length : to + wrapper.length * 2;
    tr.setSelection(
      empty
        ? TextSelection.create(tr.doc, cursor)
        : TextSelection.create(tr.doc, from + wrapper.length, to + wrapper.length),
    );
    editor.view.dispatch(tr.scrollIntoView());
    return true;
  }
  if (action === "link") {
    const label = state.doc.textBetween(from, to, " ");
    const text = `[${label}](https://)`;
    const tr = state.tr.insertText(text, from, to);
    const urlStart = from + label.length + 3;
    tr.setSelection(
      TextSelection.create(tr.doc, urlStart, urlStart + "https://".length),
    );
    editor.view.dispatch(tr.scrollIntoView());
    return true;
  }
  const prefix = SOURCE_LINE_PREFIXES[action];
  const tr = state.tr;
  if (prefix !== undefined) {
    const starts: number[] = [];
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (node.isTextblock) starts.push(pos + 1);
      return !node.isTextblock;
    });
    for (const start of starts.reverse()) tr.insertText(prefix, start);
  } else if (action === "codeBlock") {
    const $from = state.doc.resolve(from);
    const $to = state.doc.resolve(to);
    const paragraph = state.schema.nodes.paragraph!;
    tr.insert($to.after(1), paragraph.create(null, state.schema.text("```")));
    tr.insert($from.before(1), paragraph.create(null, state.schema.text("```")));
  } else {
    return true;
  }
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

export function applyFormat(
  editor: Editor,
  action: FormatAction,
  openLinkEditor: () => void,
): boolean {
  if (getEditorMode() === "source") return applySourceFormat(editor, action);
  const chain = editor.chain().focus();
  switch (action) {
    case "bold":
      return chain.toggleBold().run();
    case "italic":
      return chain.toggleItalic().run();
    case "strike":
      return chain.toggleStrike().run();
    case "code":
      return chain.toggleCode().run();
    case "link":
      openLinkEditor();
      return true;
    case "paragraph":
      return chain.setParagraph().run();
    case "bulletList":
      return chain.toggleBulletList().run();
    case "orderedList":
      return chain.toggleOrderedList().run();
    case "taskList":
      return chain.toggleTaskList().run();
    case "blockquote":
      return chain.toggleBlockquote().run();
    case "codeBlock":
      return chain.toggleCodeBlock().run();
    default: {
      const level = Number(action.slice("heading".length)) as
        | 1
        | 2
        | 3
        | 4
        | 5
        | 6;
      return chain.toggleHeading({ level }).run();
    }
  }
}

function ancestorDepth(
  $pos: ResolvedPos,
  predicate: (node: ProseMirrorNode) => boolean,
): number | null {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if (predicate($pos.node(depth))) return depth;
  }
  return null;
}

function exitCodeBlock(editor: Editor): boolean {
  const { state } = editor;
  const { $from } = state.selection;
  const block = $from.parent;
  const atEnd = $from.parentOffset === block.content.size;
  if (!atEnd || !block.textContent.endsWith("\n")) {
    return editor.commands.newlineInCode();
  }
  // A second line break on an empty last line leaves the block.
  const paragraph = state.schema.nodes.paragraph!;
  const after = $from.after();
  const tr = state.tr.delete($from.pos - 1, $from.pos);
  const insertAt = tr.mapping.map(after);
  tr.insert(insertAt, paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, insertAt + 1));
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

function newlineInListItem(editor: Editor, itemDepth: number): boolean {
  const { $from } = editor.state.selection;
  const item = $from.node(itemDepth);
  const itemType = item.type.name;
  if ($from.depth !== itemDepth + 1) return false;
  const emptyItem =
    $from.parent.content.size === 0 && item.childCount === 1;
  if (emptyItem) {
    // Second Enter on an empty item: outdent, or leave the list at the top level.
    return editor.chain().liftListItem(itemType).scrollIntoView().run();
  }
  return editor
    .chain()
    .splitListItem(itemType, itemType === "taskItem" ? { checked: false } : {})
    .scrollIntoView()
    .run();
}

function newlineInQuote(editor: Editor, quoteDepth: number): boolean {
  const { state } = editor;
  const { $from } = state.selection;
  const quote = $from.node(quoteDepth);
  const paragraph = $from.parent;
  if (
    $from.depth === quoteDepth + 1 &&
    paragraph.content.size === 0 &&
    $from.index(quoteDepth) === quote.childCount - 1
  ) {
    return editor.chain().liftEmptyBlock().scrollIntoView().run();
  }
  if (
    $from.parentOffset === 0 &&
    paragraph.content.size > 0 &&
    $from.index(quoteDepth) === 0
  ) {
    // At the very start of a quote: open a line above it.
    const insertAt = $from.before(quoteDepth);
    const tr = state.tr.insert(insertAt, state.schema.nodes.paragraph!.create());
    tr.setSelection(TextSelection.create(tr.doc, insertAt + 1));
    editor.view.dispatch(tr.scrollIntoView());
    return true;
  }
  return editor.chain().splitBlock({ keepMarks: false }).scrollIntoView().run();
}

function newlineInTable(editor: Editor): boolean {
  if (!isInTable(editor.state)) return false;
  // Move to the same column one row down, adding a row at the bottom.
  if (selectedRect(editor.state).bottom >= selectedRect(editor.state).map.height) {
    editor.chain().addRowAfter().run();
  }
  const state = editor.state;
  const rect = selectedRect(state);
  const index = rect.bottom * rect.map.width + rect.left;
  const cellPos = rect.tableStart + rect.map.map[index]!;
  editor.view.dispatch(
    state.tr
      .setSelection(TextSelection.near(state.doc.resolve(cellPos + 1)))
      .scrollIntoView(),
  );
  return true;
}

const TABLE_ROW = /^\s*\|(.+)\|\s*$/u;
const FENCE_LINE = new RegExp(`^\`\`\`(${FENCE_LANGUAGE})?\\s*$`, "u");

/** `| a | b |` + Shift+Enter starts a table with that header. */
function startTableFromRow(editor: Editor, text: string): boolean {
  const match = TABLE_ROW.exec(text);
  if (!match) return false;
  const cells = match[1]!.split("|").map((cell) => cell.trim());
  if (cells.length < 2 && cells[0] === "") return false;
  const { state } = editor;
  const { table, tableRow, tableHeader, tableCell, paragraph } =
    state.schema.nodes;
  if (!table || !tableRow || !tableHeader || !tableCell || !paragraph) {
    return false;
  }
  const header = tableRow.create(
    null,
    cells.map((cell) =>
      tableHeader.create(
        null,
        paragraph.create(null, cell ? state.schema.text(cell) : null),
      ),
    ),
  );
  const body = tableRow.create(
    null,
    cells.map(() => tableCell.create(null, paragraph.create())),
  );
  const { $from } = state.selection;
  const start = $from.before();
  const tr = state.tr.replaceWith(
    start,
    $from.after(),
    table.create(null, [header, body]),
  );
  // First body cell: table > header row > body row > cell > paragraph.
  tr.setSelection(
    TextSelection.near(tr.doc.resolve(start + 1 + header.nodeSize + 3)),
  );
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

function startCodeBlockFromFence(editor: Editor, text: string): boolean {
  const match = FENCE_LINE.exec(text);
  if (!match) return false;
  const { state } = editor;
  const codeBlock = state.schema.nodes.codeBlock;
  if (!codeBlock) return false;
  const { $from } = state.selection;
  const tr = state.tr
    .delete($from.start(), $from.end())
    .setBlockType($from.start(), $from.start(), codeBlock, {
      language: match[1] ?? null,
    });
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

/**
 * The newline key (Shift+Enter; Enter on touch keyboards) in visual mode:
 * continue lists and quotes, leave them on an empty line, add lines to code,
 * and turn a typed fence or table row into a block.
 */
export function handleMarkdownNewline(editor: Editor): boolean {
  const { state } = editor;
  if (!state.selection.empty) {
    return editor.chain().deleteSelection().run() && handleMarkdownNewline(editor);
  }
  const { $from } = state.selection;
  const parent = $from.parent;

  if (parent.type.name === "codeBlock") return exitCodeBlock(editor);

  const itemDepth = ancestorDepth(
    $from,
    (node) => node.type.name === "listItem" || node.type.name === "taskItem",
  );
  if (itemDepth !== null && $from.depth === itemDepth + 1) {
    return newlineInListItem(editor, itemDepth);
  }

  if (ancestorDepth($from, (node) => node.type.name === "table") !== null) {
    return newlineInTable(editor);
  }

  const quoteDepth = ancestorDepth(
    $from,
    (node) => node.type.name === "blockquote",
  );
  if (quoteDepth !== null && $from.depth === quoteDepth + 1) {
    return newlineInQuote(editor, quoteDepth);
  }

  if (parent.type.name === "paragraph" && $from.depth === 1) {
    const text = parent.textContent;
    if ($from.parentOffset === parent.content.size) {
      if (startCodeBlockFromFence(editor, text)) return true;
      if (startTableFromRow(editor, text)) return true;
    }
  }

  return editor.chain().splitBlock({ keepMarks: false }).scrollIntoView().run();
}

/** Alt+Enter: a line break inside the current block (list item, quote, cell). */
export function insertLineBreak(editor: Editor): boolean {
  if (editor.state.selection.$from.parent.type.name === "codeBlock") {
    return editor.commands.newlineInCode();
  }
  return editor.chain().setHardBreak().scrollIntoView().run();
}
