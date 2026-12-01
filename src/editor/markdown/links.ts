import type { Editor } from "@tiptap/core";

const SCHEME = /^[a-z][a-z0-9+.-]*:/iu;
const UNSAFE_SCHEME = /^(?:javascript|data|vbscript):/iu;
const LOOKS_LIKE_HOST = /^(?:localhost|[\w-]+(?:\.[\w-]+)+)(?::\d+)?(?:[/?#]|$)/iu;
const SINGLE_URL = /^(?:https?:\/\/|mailto:)\S+$/iu;

/** A typed link target as an href, or null when it must not become a link. */
export function normalizeHref(input: string): string | null {
  const value = input.trim();
  if (value.length === 0 || /\s/u.test(value)) return null;
  if (UNSAFE_SCHEME.test(value)) return null;
  if (SCHEME.test(value)) return value;
  if (LOOKS_LIKE_HOST.test(value)) return `https://${value}`;
  return value;
}

/** Whether pasted text is a single URL that can link the selected text. */
export function isPastedUrl(text: string): boolean {
  return SINGLE_URL.test(text.trim());
}

const linkEditorRequests = new WeakMap<Editor, Set<() => void>>();

/** Asks the editor's formatting bubble to open its link field (Cmd+K). */
export function requestLinkEditor(editor: Editor): void {
  for (const listener of linkEditorRequests.get(editor) ?? []) listener();
}

export function onLinkEditorRequest(
  editor: Editor,
  listener: () => void,
): () => void {
  let listeners = linkEditorRequests.get(editor);
  if (!listeners) {
    listeners = new Set();
    linkEditorRequests.set(editor, listeners);
  }
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Sets, edits or inserts a link at the selection. */
export function applyLink(editor: Editor, href: string): void {
  const { state } = editor;
  const { empty } = state.selection;
  if (!empty) {
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    return;
  }
  if (editor.isActive("link")) {
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    return;
  }
  const label = href.replace(/^mailto:/iu, "");
  editor
    .chain()
    .focus()
    .insertContent({
      type: "text",
      text: label,
      marks: [{ type: "link", attrs: { href } }],
    })
    .unsetMark("link")
    .run();
}

export function removeLink(editor: Editor): void {
  editor.chain().focus().extendMarkRange("link").unsetLink().run();
}
