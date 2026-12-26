import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ named: [] as string[], guessed: 0 }));

vi.mock("lowlight", async (original) => {
  const real = await original<typeof import("lowlight")>();
  return {
    ...real,
    createLowlight(grammars: Parameters<typeof real.createLowlight>[0]) {
      const lowlight = real.createLowlight(grammars);
      return {
        ...lowlight,
        highlight(language: string, text: string) {
          calls.named.push(language);
          return lowlight.highlight(language, text);
        },
        highlightAuto(text: string) {
          calls.guessed += 1;
          return lowlight.highlightAuto(text);
        },
      };
    },
  };
});

const { common, createLowlight } = await vi.importActual<
  typeof import("lowlight")
>("lowlight");
const reference = createLowlight(common);
const { codeHighlighter } = await import("./highlight");

const PYTHON = `import os

def ports(count):
    """Free ports, one for every worker."""
    for index in range(count):
        yield 9000 + index  # never a fixed one

class Runner:
    def __init__(self, workers=4):
        self.workers = workers
`;

beforeEach(() => {
  calls.named = [];
  calls.guessed = 0;
});

describe("colours of code blocks", () => {
  it("are those of highlight.js, with a language and without one", () => {
    expect(codeHighlighter.highlight("python", PYTHON).children).toEqual(
      reference.highlight("python", PYTHON).children,
    );
    expect(codeHighlighter.highlightAuto(PYTHON).children).toEqual(
      reference.highlightAuto(PYTHON).children,
    );
  });

  it("are not worked out again for a block that did not change", () => {
    const code = `${PYTHON}\nfirst = 1`;
    const tree = codeHighlighter.highlight("python", code);
    const guessed = codeHighlighter.highlightAuto(code);
    calls.named = [];
    calls.guessed = 0;
    for (let edit = 0; edit < 5; edit += 1) {
      expect(codeHighlighter.highlight("python", code)).toBe(tree);
      expect(codeHighlighter.highlightAuto(code)).toBe(guessed);
    }
    expect(calls).toEqual({ named: [], guessed: 0 });
  });

  it("take one guess of the language for a whole run of typing", () => {
    let code = `${PYTHON.repeat(5)}\nsecond = `;
    codeHighlighter.highlightAuto(code);
    const before = calls.guessed;
    for (const char of 'Runner(workers=8).start("fast")') {
      code += char;
      const { children } = codeHighlighter.highlightAuto(code);
      expect(children).toEqual(reference.highlight("python", code).children);
    }
    // In the middle as well, not only at the end.
    code = code.replace("one for every", "one for each");
    codeHighlighter.highlightAuto(code);
    expect(calls.guessed).toBe(before);
    expect(new Set(calls.named)).toEqual(new Set(["python"]));
  });

  it("follow a block that turns into another language", () => {
    let code = "x";
    for (const char of "SELECT id FROM arts WHERE author_id = 5 ORDER BY id") {
      code += char;
      // A short text is guessed anew every time, so its colours are never old.
      expect(codeHighlighter.highlightAuto(code).children).toEqual(
        reference.highlightAuto(code).children,
      );
    }
    code = PYTHON.repeat(5);
    codeHighlighter.highlightAuto(code);
    const before = calls.guessed;
    for (let line = 0; line < 40; line += 1) {
      code += `\nvalue_${line} = ${line}`;
      codeHighlighter.highlightAuto(code);
    }
    // A long one is looked at again every tenth of its length.
    expect(calls.guessed - before).toBeGreaterThan(2);
    expect(calls.guessed - before).toBeLessThan(8);
  });

  it("start over when the whole code is replaced", () => {
    codeHighlighter.highlightAuto(PYTHON.repeat(5));
    const before = calls.guessed;
    codeHighlighter.highlightAuto(
      '<!doctype html>\n<html lang="en">\n  <body class="page"></body>\n</html>\n<!-- a page that is about as long as the program it replaces, and then some more -->',
    );
    expect(calls.guessed).toBe(before + 1);
  });

  it("offer what the editor asks for", () => {
    expect(codeHighlighter.registered("python")).toBe(true);
    expect(codeHighlighter.registered("no-such-language")).toBe(false);
    expect(codeHighlighter.listLanguages()).toContain("typescript");
  });
});
