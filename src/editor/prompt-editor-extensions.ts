import { Placeholder } from "@tiptap/extensions/placeholder";
import Blockquote from "@tiptap/extension-blockquote";
import Bold from "@tiptap/extension-bold";
import Code from "@tiptap/extension-code";
import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import Document from "@tiptap/extension-document";
import HardBreak from "@tiptap/extension-hard-break";
import Heading from "@tiptap/extension-heading";
import HorizontalRule from "@tiptap/extension-horizontal-rule";
import Italic from "@tiptap/extension-italic";
import Link from "@tiptap/extension-link";
import {
  BulletList,
  ListItem,
  ListKeymap,
  OrderedList,
  TaskItem,
  TaskList,
} from "@tiptap/extension-list";
import Paragraph from "@tiptap/extension-paragraph";
import Strike from "@tiptap/extension-strike";
import {
  Table,
  TableCell,
  TableHeader,
  TableRow,
} from "@tiptap/extension-table";
import Text from "@tiptap/extension-text";
import { UndoRedo } from "@tiptap/extensions/undo-redo";
import { TrailingNode } from "@tiptap/extensions/trailing-node";
import type { AnyExtension } from "@tiptap/react";
import { common, createLowlight } from "lowlight";
import {
  PromptDecorationExtension,
  type PromptDecorationExtensionOptions,
} from "./prompt-decoration-extension";
import { PromptMentionExtension } from "./prompt-mention-extension";
import {
  MarkdownInputExtension,
  SourceModeGuard,
} from "./markdown/input-rules";
import { getEditorMode } from "./markdown/mode";
import { MarkdownPasteExtension } from "./markdown/paste";

interface PromptEditorExtensionsOptions extends PromptDecorationExtensionOptions {
  getPlaceholder: () => string;
}

const lowlight = createLowlight(common);

/** Bold and italic remember `_` delimiters so `__init__.py` round-trips. */
const markerAttribute = {
  marker: {
    default: null,
    rendered: false,
    keepOnSplit: true,
  },
};

const MarkdownBold = Bold.extend({
  addAttributes: () => markerAttribute,
});

const MarkdownItalic = Italic.extend({
  addAttributes: () => markerAttribute,
});

const MarkdownCodeBlock = CodeBlockLowlight.extend({
  renderHTML({ node, HTMLAttributes }) {
    const language =
      typeof node.attrs.language === "string" ? node.attrs.language : "";
    return [
      "pre",
      {
        ...HTMLAttributes,
        "data-language": language,
        spellcheck: "false",
      },
      [
        "code",
        { class: language ? `language-${language} hljs` : "hljs" },
        0,
      ],
    ];
  },
}).configure({
  lowlight,
  defaultLanguage: null,
  enableTabIndentation: true,
  tabSize: 2,
  // Shift+Enter handling owns exiting the block (see markdown/keyboard.ts).
  exitOnTripleEnter: false,
});

const WEB_URL = /^(?:https?:\/\/|www\.)/iu;

export function isAutolinkableUrl(url: string): boolean {
  return WEB_URL.test(url);
}

export function promptEditorExtensions({
  getPlaceholder,
  getDecorationSources,
  onRuleError,
}: PromptEditorExtensionsOptions): AnyExtension[] {
  return [
    Document,
    Paragraph,
    Text,
    HardBreak,
    Blockquote,
    Heading.configure({ levels: [1, 2, 3, 4, 5, 6] }),
    BulletList,
    OrderedList,
    ListItem,
    TaskList,
    TaskItem.configure({ nested: true }),
    ListKeymap,
    MarkdownCodeBlock,
    HorizontalRule,
    Table.configure({ resizable: false, allowTableNodeSelection: false }),
    TableRow,
    TableHeader,
    TableCell,
    MarkdownBold,
    MarkdownItalic,
    Strike,
    Code,
    // Text typed right after a link is not part of it.
    Link.extend({ inclusive: () => false }).configure({
      openOnClick: false,
      enableClickSelection: false,
      linkOnPaste: false,
      autolink: true,
      defaultProtocol: "https",
      shouldAutoLink: (url) =>
        getEditorMode() === "visual" && isAutolinkableUrl(url),
      HTMLAttributes: {
        rel: "noopener noreferrer nofollow",
        target: null,
      },
    }),
    UndoRedo,
    TrailingNode,
    Placeholder.configure({
      placeholder: () => getPlaceholder(),
    }),
    MarkdownInputExtension,
    MarkdownPasteExtension,
    SourceModeGuard,
    PromptMentionExtension,
    PromptDecorationExtension.configure({
      ...(getDecorationSources !== undefined ? { getDecorationSources } : {}),
      ...(onRuleError !== undefined ? { onRuleError } : {}),
    }),
  ];
}
