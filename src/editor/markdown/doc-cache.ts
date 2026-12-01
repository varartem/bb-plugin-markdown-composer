import type { ComposerMention } from "@get-bb/plugin-sdk/app";
import type { JSONContent } from "@tiptap/core";

/**
 * Remembers the exact document behind the Markdown each composer produced.
 * Markdown cannot say "this `# comment` line is literal text", so a remount
 * (switching threads, recalling history, editing a sent message) restores the
 * user's own document instead of re-reading the Markdown. Text that never came
 * from this editor is parsed as usual.
 *
 * One slot per draft (the composer key) plus a ring of sent messages, so
 * typing in one draft never evicts another.
 */
const SCHEMA_VERSION = 1;
const STORAGE_KEY = `bb-plugin-markdown-composer:docs:v${SCHEMA_VERSION}`;
const MAX_SLOTS = 80;
const MAX_SENT = 30;
const MAX_PERSISTED_CHARS = 40_000;
const PERSIST_DELAY_MS = 1_000;

interface Entry {
  key: string;
  doc: JSONContent;
}

const slots = new Map<string, Entry>();
let sentCounter = 0;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function textKey(text: string, mentions: readonly ComposerMention[]): string {
  return mentions.length === 0
    ? text
    : `${text}\u0000${JSON.stringify(mentions)}`;
}

function load(): void {
  try {
    const stored = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!stored) return;
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return;
    for (const item of parsed) {
      if (
        Array.isArray(item) &&
        typeof item[0] === "string" &&
        typeof item[1] === "string" &&
        item[2] !== null &&
        typeof item[2] === "object"
      ) {
        slots.set(item[0], { key: item[1], doc: item[2] as JSONContent });
        if (item[0].startsWith("sent:")) sentCounter += 1;
      }
    }
  } catch {
    slots.clear();
  }
}

function persist(): void {
  persistTimer = null;
  try {
    const items = [...slots.entries()]
      .filter(([, entry]) => entry.key.length <= MAX_PERSISTED_CHARS)
      .map(([slot, entry]) => [slot, entry.key, entry.doc]);
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Quota exceeded: keep the in-memory copy only.
  }
}

function schedulePersist(): void {
  if (persistTimer !== null) return;
  persistTimer = setTimeout(persist, PERSIST_DELAY_MS);
}

function touch(slot: string, entry: Entry): void {
  slots.delete(slot);
  slots.set(slot, entry);
  while (slots.size > MAX_SLOTS) {
    const oldest = slots.keys().next().value;
    if (oldest === undefined) break;
    slots.delete(oldest);
  }
  schedulePersist();
}

load();

export function rememberDocument(
  slot: string,
  text: string,
  mentions: readonly ComposerMention[],
  doc: JSONContent,
): void {
  if (text.trim().length === 0) return;
  touch(slot, { key: textKey(text, mentions), doc });
}

/** Keeps a submitted draft's document for editing the sent message later. */
export function rememberSentDocument(slot: string): void {
  const entry = slots.get(slot);
  if (!entry) return;
  sentCounter += 1;
  touch(`sent:${sentCounter % MAX_SENT}`, entry);
}

export function recallDocument(
  text: string,
  mentions: readonly ComposerMention[],
): JSONContent | null {
  if (text.trim().length === 0) return null;
  const key = textKey(text, mentions);
  for (const entry of slots.values()) {
    if (entry.key === key) return entry.doc;
  }
  return null;
}
