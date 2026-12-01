import { useSyncExternalStore } from "react";

/** How every Markdown composer shows the draft: formatted, or as Markdown source. */
export type EditorMode = "visual" | "source";

const STORAGE_KEY = "bb-plugin-markdown-composer:mode";
const listeners = new Set<() => void>();

function readStoredMode(): EditorMode {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) === "source"
      ? "source"
      : "visual";
  } catch {
    return "visual";
  }
}

let mode: EditorMode = readStoredMode();

export function getEditorMode(): EditorMode {
  return mode;
}

export function setEditorMode(next: EditorMode): void {
  if (next === mode) return;
  mode = next;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, next);
  } catch {
    // Private mode or a full quota: the choice still holds for this session.
  }
  for (const listener of listeners) listener();
}

export function toggleEditorMode(): void {
  setEditorMode(mode === "visual" ? "source" : "visual");
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useEditorMode(): EditorMode {
  return useSyncExternalStore(subscribe, getEditorMode, getEditorMode);
}
