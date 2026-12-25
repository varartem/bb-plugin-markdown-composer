// @vitest-environment jsdom
import type { ComposerMention } from "@get-bb/plugin-sdk/app";
import { Editor, getSchema } from "@tiptap/core";
import { Node } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";
import { promptEditorExtensions } from "../prompt-editor-extensions";
import {
  promptEditorCopiedSlice,
  promptEditorSerializationFromDoc,
  promptEditorValueFromDoc,
} from "../prompt-editor-serialization";
import { handleMarkdownNewline } from "./keyboard";
import { setEditorMode } from "./mode";
import { parseMarkdown } from "./parse";
import { looksLikeMarkdown } from "./paste";

const extensions = promptEditorExtensions({ getPlaceholder: () => "" });
const schema = getSchema(extensions);

function parse(text: string, mentions: ComposerMention[] = []) {
  return Node.fromJSON(schema, parseMarkdown(text, mentions));
}

function roundTrip(text: string, mentions: ComposerMention[] = []) {
  return promptEditorValueFromDoc(parse(text, mentions));
}

describe("Markdown round-trip", () => {
  it.each([
    "plain line\nsecond line",
    "**bold** and *italic* and ~~gone~~ and `code`",
    "__init__.py stays as written, so does _this_",
    "***both*** marks",
    "# Title\n\n## Subtitle\n\n### Third",
    "- one\n- two\n  - nested\n    - deeper\n- three",
    "3. three\n4. four\n5. five",
    "- [ ] todo\n- [x] done",
    "```python\ndef f():\n    return 1\n```",
    "```\nno language\n```",
    "before\n\n---\n\nafter",
    "| a | b |\n| --- | --- |\n| 1 | 2 |",
    "> quoted **text**\n> second line",
    "[a link](https://example.com) and https://bare.example.com/path",
    "regex \\d+\\.\\w and C:\\Users\\me",
    "<context>\nsome *notes*\n</context>",
    "Traceback (most recent call last):\n  File \"x.py\", line 1\n    foo()",
    "first\n\n\nthird after two blank lines",
    "\nleading blank line",
    "intro\n\n- item\n\noutro",
    "1. step\n   ```sh\n   npm test\n   ```\n2. next",
  ])("keeps %j", (text) => {
    expect(roundTrip(text).text).toBe(text);
  });

  it("normalizes other list and heading spellings", () => {
    expect(roundTrip("* a\n+ b").text).toBe("- a\n\n- b");
    expect(roundTrip("Title\n=====").text).toBe("# Title");
  });

  it("keeps mention ranges through formatting", () => {
    const text = "see **@src/app.ts** now";
    const from = text.indexOf("@");
    const mention: ComposerMention = {
      kind: "path",
      path: "src/app.ts",
      source: "workspace",
      entryKind: "file",
      label: "app.ts",
      from,
      to: from + "@src/app.ts".length,
    };
    const value = roundTrip(text, [mention]);
    expect(value.text).toBe(text);
    expect(value.mentions).toEqual([mention]);
  });

  it("maps serialized text back to document positions", () => {
    const doc = parse("- **bold** word");
    const { text, offsetMapping } = promptEditorSerializationFromDoc(doc);
    for (const segment of offsetMapping) {
      expect(doc.textBetween(segment.docFrom, segment.docTo)).toBe(
        text.slice(segment.textFrom, segment.textTo),
      );
    }
  });
});

describe("Markdown serialization of edited documents", () => {
  it("moves whitespace outside of marks", () => {
    const doc = schema.node("doc", null, [
      schema.node("paragraph", null, [
        schema.text("a "),
        schema.text("bold ", [schema.marks.bold!.create()]),
        schema.text("b"),
      ]),
    ]);
    expect(promptEditorValueFromDoc(doc).text).toBe("a **bold** b");
  });

  it("writes a link whose text is its address as a bare URL", () => {
    const href = "https://example.com";
    const doc = schema.node("doc", null, [
      schema.node("paragraph", null, [
        schema.text(href, [schema.marks.link!.create({ href })]),
      ]),
    ]);
    expect(promptEditorValueFromDoc(doc).text).toBe(href);
  });

  it("fences code that contains backticks", () => {
    const doc = schema.node("doc", null, [
      schema.node("paragraph", null, [
        schema.text("a `b` c", [schema.marks.code!.create()]),
      ]),
    ]);
    expect(promptEditorValueFromDoc(doc).text).toBe("``a `b` c``");
  });
});

describe("looksLikeMarkdown", () => {
  it.each([
    "# Plan\n\nDo the thing",
    "- first\n- second",
    "Use **this** one",
    "```js\nx()\n```",
    "| a | b |\n|---|---|\n| 1 | 2 |",
  ])("formats %j", (text) => {
    expect(looksLikeMarkdown(text)).toBe(true);
  });

  it.each([
    "just a sentence",
    "def f():\n    # comment\n    return 1",
    "const a = 1;\n# not a heading;\nlet b = 2;",
    "2 * 3 * 4",
  ])("keeps %j literal", (text) => {
    expect(looksLikeMarkdown(text)).toBe(false);
  });
});

describe("editing", () => {
  let editor: Editor | null = null;

  function createEditor(markdown: string, caretAtText?: string) {
    editor = new Editor({
      element: document.createElement("div"),
      extensions,
      content: parseMarkdown(markdown, []),
    });
    if (caretAtText !== undefined) {
      let position = editor.state.doc.content.size;
      editor.state.doc.descendants((node, pos) => {
        if (node.isText && node.text?.includes(caretAtText)) {
          position = pos + node.text.indexOf(caretAtText) + caretAtText.length;
        }
      });
      editor.view.dispatch(
        editor.state.tr.setSelection(
          TextSelection.create(editor.state.doc, position),
        ),
      );
    }
    return editor;
  }

  function type(target: Editor, text: string) {
    for (const char of text) {
      const { from, to } = target.state.selection;
      const handled = target.view.someProp("handleTextInput", (handler) =>
        handler(target.view, from, to, char, () =>
          target.state.tr.insertText(char, from, to),
        ),
      );
      if (!handled) target.view.dispatch(target.state.tr.insertText(char));
    }
  }

  const markdown = (target: Editor) => promptEditorValueFromDoc(target.state.doc).text;

  afterEach(() => {
    editor?.destroy();
    editor = null;
    setEditorMode("visual");
  });

  it("formats Markdown typed into the editor", () => {
    const target = createEditor("");
    type(target, "# Title");
    expect(target.state.doc.firstChild?.type.name).toBe("heading");
    expect(markdown(target)).toBe("# Title");
  });

  it("formats bold typed between asterisks", () => {
    const target = createEditor("");
    type(target, "say **hi** ");
    expect(markdown(target)).toBe("say **hi** ");
    expect(target.state.doc.textContent).toBe("say hi ");
  });

  it("continues a list and leaves it on an empty item", () => {
    const target = createEditor("- one", "one");
    handleMarkdownNewline(target);
    type(target, "two");
    expect(markdown(target)).toBe("- one\n- two");
    handleMarkdownNewline(target);
    handleMarkdownNewline(target);
    type(target, "after");
    expect(markdown(target)).toBe("- one\n- two\n\nafter");
  });

  it("renumbers ordered lists", () => {
    const target = createEditor("1. a\n2. b", "a");
    handleMarkdownNewline(target);
    type(target, "inserted");
    expect(markdown(target)).toBe("1. a\n2. inserted\n3. b");
  });

  it("indents and outdents list items", () => {
    const target = createEditor("- a\n- b", "b");
    expect(target.commands.sinkListItem("listItem")).toBe(true);
    expect(markdown(target)).toBe("- a\n  - b");
    expect(target.commands.liftListItem("listItem")).toBe(true);
    expect(markdown(target)).toBe("- a\n- b");
  });

  it("turns `[ ] ` in a bullet item into a checklist", () => {
    const target = createEditor("- ", undefined);
    target.commands.setTextSelection(3);
    type(target, "[ ] task");
    expect(markdown(target)).toBe("- [ ] task");
  });

  it("adds lines to code and leaves it after an empty line", () => {
    const target = createEditor("```js\nx()\n```", "x()");
    handleMarkdownNewline(target);
    type(target, "y()");
    handleMarkdownNewline(target);
    handleMarkdownNewline(target);
    type(target, "done");
    expect(markdown(target)).toBe("```js\nx()\ny()\n```\n\ndone");
  });

  it("opens a code block from a typed fence", () => {
    const target = createEditor("");
    type(target, "```ts");
    handleMarkdownNewline(target);
    type(target, "let a");
    expect(markdown(target)).toBe("```ts\nlet a\n```");
  });

  it("starts a table from a typed header row", () => {
    const target = createEditor("| name | value |", "value |");
    handleMarkdownNewline(target);
    type(target, "x");
    expect(markdown(target)).toBe(
      "| name | value |\n| --- | --- |\n| x |  |",
    );
  });

  it("keeps typed Markdown literal in source mode", () => {
    setEditorMode("source");
    const target = createEditor("");
    type(target, "# not a heading **x**");
    expect(target.state.doc.firstChild?.type.name).toBe("paragraph");
    expect(markdown(target)).toBe("# not a heading **x**");
  });
});

describe("pasting Markdown", () => {
  it("undoes the formatting first, then the paste", async () => {
    const { pasteMarkdown } = await import("./paste");
    const editor = new Editor({
      element: document.createElement("div"),
      extensions,
      enablePasteRules: false,
      content: parseMarkdown("intro", []),
    });
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    editor.commands.splitBlock();
    pasteMarkdown(editor, "- **a**\n- b", (tr) => tr);
    const text = () => promptEditorValueFromDoc(editor.state.doc).text;
    expect(text()).toBe("intro\n\n- **a**\n- b");
    editor.commands.undo();
    expect(editor.state.doc.textContent).toContain("- **a**");
    editor.commands.undo();
    expect(text()).toBe("intro");
    editor.commands.redo();
    editor.commands.redo();
    expect(text()).toBe("intro\n\n- **a**\n- b");
    editor.destroy();
  });

  it("draws the page and saves the draft once", async () => {
    const { pasteMarkdown } = await import("./paste");
    let updates = 0;
    const editor = new Editor({
      element: document.createElement("div"),
      extensions,
      content: parseMarkdown("", []),
      onUpdate: () => {
        updates += 1;
      },
    });
    let draws = 0;
    const updateState = editor.view.updateState.bind(editor.view);
    editor.view.updateState = (state) => {
      draws += 1;
      updateState(state);
    };
    pasteMarkdown(editor, "# Title\n\n- **a**\n- b", (tr) => tr);
    expect({ draws, updates }).toEqual({ draws: 1, updates: 1 });
    editor.destroy();
  });
});

describe("copying everything", () => {
  function copyAllAndPaste(content: string, into = ""): string {
    const editor = new Editor({
      element: document.createElement("div"),
      extensions,
      content: parseMarkdown(content, []),
      editorProps: {
        transformCopied: (slice, view) =>
          promptEditorCopiedSlice(slice, view.state.selection),
      },
    });
    editor.commands.selectAll();
    const { dom } = editor.view.serializeForClipboard(
      editor.state.selection.content(),
    );
    editor.commands.setContent(parseMarkdown(into, []));
    editor.commands.focus("end");
    // jsdom has no ClipboardEvent, which pasteHTML would make by itself.
    const event = new Event("paste") as ClipboardEvent;
    editor.view.pasteHTML(dom.innerHTML, event);
    editor.view.pasteHTML(dom.innerHTML, event);
    const { text } = promptEditorValueFromDoc(editor.state.doc);
    editor.destroy();
    return text;
  }

  it("adds no line break around a single line", () => {
    expect(copyAllAndPaste("word")).toBe("wordword");
    expect(copyAllAndPaste("word", "before:")).toBe("before:wordword");
    expect(copyAllAndPaste("**bold** word")).toBe("**bold** word**bold** word");
  });

  it("keeps the line breaks between lines", () => {
    expect(copyAllAndPaste("one\ntwo", "0:")).toBe("0:one\ntwoone\ntwo");
  });

  it("keeps blocks as blocks", () => {
    expect(copyAllAndPaste("- a\n- b", "before")).toContain("before\n\n- a\n- b");
    expect(copyAllAndPaste("# Title", "before")).toContain("before\n\n# Title");
  });
});
