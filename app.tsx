import {
  definePluginApp,
  experimental_useComposerRenderer as useComposerRenderer,
} from "@get-bb/plugin-sdk/app";
import { toggleEditorMode } from "./src/editor/markdown/mode";
import { PromptBoxInternal } from "./src/PromptBoxInternal";
import "./src/composer.css";
import "./src/markdown.css";

function MarkdownComposer() {
  const { input } = useComposerRenderer();
  return <PromptBoxInternal {...input} />;
}

export default definePluginApp((app) => {
  app.slots.experimental_composer({
    id: "markdown-composer",
    title: "Markdown",
    description:
      "bb's composer with visual Markdown: formatting, lists, checklists, links, code, tables and a Markdown source view.",
    component: MarkdownComposer,
  });

  app.composer.experimental_registerCommand({
    id: "toggle-markdown-source",
    title: "Toggle Markdown source",
    run: () => toggleEditorMode(),
  });
});
