import { Extension, InputRule } from "@tiptap/core";
import type { Node as ProseMirrorNode, ResolvedPos } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { getEditorMode } from "./mode";

/** Characters allowed in a fence's language name: `c++`, `c#`, `objective-c`. */
export const FENCE_LANGUAGE = "[\\w+#.-]+";
const fenceInput = new RegExp(`^\`\`\`(${FENCE_LANGUAGE})?\\s$`, "u");
const taskInBulletItem = /^\[([ xX]?)\]\s$/u;
const markdownLink = /(?:^|[^!])\[([^\]\n]+)\]\(([^)\s]+)\)$/u;

function listItemDepth($pos: ResolvedPos): number | null {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if ($pos.node(depth).type.name === "listItem") return depth;
  }
  return null;
}

/**
 * `[ ] ` at the start of a bullet item turns the whole list into a checklist
 * (TipTap's own rule would nest a new checklist inside the item).
 */
const bulletItemToTask = new InputRule({
  find: taskInBulletItem,
  handler: ({ state, range, match }) => {
    const $from = state.doc.resolve(range.from);
    const itemDepth = listItemDepth($from);
    if (itemDepth === null || $from.depth !== itemDepth + 1) return null;
    if ($from.index(itemDepth) !== 0) return null;
    const listDepth = itemDepth - 1;
    const list = $from.node(listDepth);
    const { taskList, taskItem } = state.schema.nodes;
    if (list.type.name !== "bulletList" || !taskList || !taskItem) return null;
    const currentIndex = $from.index(listDepth);
    const checked = (match[1] ?? "").toLowerCase() === "x";
    const items: ProseMirrorNode[] = [];
    list.forEach((item, _offset, index) => {
      items.push(
        taskItem.create(
          { checked: index === currentIndex ? checked : false },
          item.content,
        ),
      );
    });
    const listPos = $from.before(listDepth);
    // Item types change but sizes do not, so `range` still points into the item.
    const tr = state.tr
      .replaceWith(listPos, listPos + list.nodeSize, taskList.create(null, items))
      .delete(range.from, range.to);
    tr.setSelection(TextSelection.create(tr.doc, range.from));
    return undefined;
  },
});

/** ```` ```python ```` followed by a space opens a code block in that language. */
const fenceToCodeBlock = new InputRule({
  find: fenceInput,
  handler: ({ state, range, match }) => {
    const codeBlock = state.schema.nodes.codeBlock;
    if (!codeBlock) return null;
    const $start = state.doc.resolve(range.from);
    if (!$start.node(-1).canReplaceWith(
      $start.index(-1),
      $start.indexAfter(-1),
      codeBlock,
    )) {
      return null;
    }
    state.tr
      .delete(range.from, range.to)
      .setBlockType(range.from, range.from, codeBlock, {
        language: match[1] ?? null,
      });
    return undefined;
  },
});

/** `[text](https://…)` becomes a link as soon as the parenthesis closes. */
const typedLink = new InputRule({
  find: markdownLink,
  handler: ({ state, range, match }) => {
    const link = state.schema.marks.link;
    const label = match[1];
    const href = match[2];
    if (!link || !label || !href) return null;
    const prefixLength = match[0].startsWith("[") ? 0 : 1;
    const from = range.from + prefixLength;
    state.tr
      .replaceWith(
        from,
        range.to,
        state.schema.text(label, [link.create({ href })]),
      )
      .removeStoredMark(link);
    return undefined;
  },
});

export const MarkdownInputExtension = Extension.create({
  name: "markdownInput",
  priority: 1000,
  addInputRules() {
    return [bulletItemToTask, fenceToCodeBlock, typedLink];
  },
  addKeyboardShortcuts() {
    return {
      // Backspace right after a conversion restores the typed Markdown;
      // at the start of a heading it turns the heading back into text.
      Backspace: ({ editor }) => {
        if (editor.commands.undoInputRule()) return true;
        const { selection } = editor.state;
        if (!selection.empty || selection.$from.parentOffset !== 0) {
          return false;
        }
        if (selection.$from.parent.type.name !== "heading") return false;
        return editor.commands.setParagraph();
      },
    };
  },
});

const sourceModeGuardKey = new PluginKey("markdownSourceModeGuard");

/**
 * In Markdown source mode typed text stays literal: this runs before every
 * input-rule plugin and inserts the text itself.
 */
export const SourceModeGuard = Extension.create({
  name: "markdownSourceModeGuard",
  priority: 10_000,
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: sourceModeGuardKey,
        props: {
          handleTextInput(view, from, to, text) {
            if (getEditorMode() !== "source") return false;
            view.dispatch(view.state.tr.insertText(text, from, to));
            return true;
          },
        },
      }),
    ];
  },
});
