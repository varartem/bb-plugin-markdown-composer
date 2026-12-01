import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import { promptEditorExtensions } from "./prompt-editor-extensions";
import { Node } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { promptEditorValueFromDoc } from "./prompt-editor-serialization";
import { createRemoveEmptyBlockquotesTransaction } from "./prompt-editor-blockquote";

const schema = getSchema(promptEditorExtensions({ getPlaceholder: () => "" }));

function stateFromJson(docJson: unknown, selectionPosition: number) {
  const doc = Node.fromJSON(schema, docJson);
  return EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, selectionPosition),
  });
}

describe("createRemoveEmptyBlockquotesTransaction", () => {
  it("removes an empty blockquote left after cutting quote text", () => {
    const state = stateFromJson(
      {
        type: "doc",
        content: [
          {
            type: "blockquote",
            content: [{ type: "paragraph" }],
          },
        ],
      },
      2,
    );

    const transaction = createRemoveEmptyBlockquotesTransaction(state);
    expect(transaction).not.toBeNull();
    const nextState = state.apply(transaction!);

    expect(nextState.doc.toString()).toBe("doc(paragraph)");
    expect(promptEditorValueFromDoc(nextState.doc).text).toBe("");
  });

  it("keeps non-empty blockquotes", () => {
    const state = stateFromJson(
      {
        type: "doc",
        content: [
          {
            type: "blockquote",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "quote" }],
              },
            ],
          },
        ],
      },
      2,
    );

    expect(createRemoveEmptyBlockquotesTransaction(state)).toBeNull();
  });
});
