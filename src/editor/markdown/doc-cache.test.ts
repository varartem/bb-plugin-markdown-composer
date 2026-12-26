// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

let cache: typeof import("./doc-cache");
let writes: string[];

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  writes = [];
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem(key: string, value: string) {
      kept.set(key, value);
      writes.push(value);
    },
  });
  cache = await import("./doc-cache");
});
afterEach(() => {
  // A module of an earlier test must not write into the next one.
  vi.runAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const type = (text: string) => cache.rememberDocument("draft", text, [], doc(text));

describe("documents behind the drafts", () => {
  it("are written once typing pauses, not in the middle of it", () => {
    for (let index = 1; index <= 20; index += 1) {
      type("x".repeat(index));
      vi.advanceTimersByTime(150);
    }
    expect(writes).toEqual([]);
    vi.advanceTimersByTime(1_000);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain("x".repeat(20));
  });

  it("are written every ten seconds of typing without a pause", () => {
    for (let index = 1; index <= 150; index += 1) {
      type("x".repeat(index));
      vi.advanceTimersByTime(150);
    }
    expect(writes).toHaveLength(2);
  });

  it("are written when the window closes", () => {
    type("the last word");
    window.dispatchEvent(new Event("pagehide"));
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain("the last word");
    vi.advanceTimersByTime(60_000);
    expect(writes).toHaveLength(1);
  });

  it("come back after a restart", async () => {
    type("# not a heading");
    vi.advanceTimersByTime(1_000);
    vi.resetModules();
    const { recallDocument } = await import("./doc-cache");
    expect(recallDocument("# not a heading", [])).toEqual(doc("# not a heading"));
  });
});
