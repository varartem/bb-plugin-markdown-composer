import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import type { Editor } from "@tiptap/core";
import { isInTable } from "@tiptap/pm/tables";
import { NodeSelection } from "@tiptap/pm/state";
import { useEditorState } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent as ReactKeyboardEvent,
  type SVGProps,
} from "react";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { cn } from "@/lib/utils";
import {
  applyFormat,
  ALT_LABEL,
  MOD_LABEL,
  SHIFT_LABEL,
  type FormatAction,
} from "./editor/markdown/keyboard";
import {
  applyLink,
  normalizeHref,
  onLinkEditorRequest,
  removeLink,
} from "./editor/markdown/links";
import { getEditorMode } from "./editor/markdown/mode";
import {
  BoldIcon,
  BulletListIcon,
  CheckIcon,
  CodeBlockIcon,
  CodeIcon,
  ColumnAddIcon,
  ColumnRemoveIcon,
  ExternalIcon,
  HeadingIcon,
  ItalicIcon,
  LinkIcon,
  OrderedListIcon,
  PencilIcon,
  QuoteIcon,
  RowAddIcon,
  RowRemoveIcon,
  StrikeIcon,
  TaskListIcon,
  TrashIcon,
  UnlinkIcon,
} from "./markdown-icons";

type Panel = "format" | "link-view" | "link-edit" | "table";

interface ToolButtonProps {
  label: string;
  shortcut?: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  active?: boolean;
  destructive?: boolean;
  onRun: () => void;
}

function ToolButton({
  label,
  shortcut,
  icon: IconComponent,
  active = false,
  destructive = false,
  onRun,
}: ToolButtonProps) {
  const title = shortcut ? `${label} (${shortcut})` : label;
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      // Keep the editor's selection and focus.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onRun}
      className={cn(
        "inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors",
        "hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
        active && "bg-accent text-foreground",
        destructive && "hover:text-destructive",
      )}
    >
      <IconComponent className="size-4" />
    </button>
  );
}

function Divider() {
  return <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-border" />;
}

function selectionIsText(editor: Editor): boolean {
  const { selection } = editor.state;
  return !selection.empty && !(selection instanceof NodeSelection);
}

function currentPanel(editor: Editor, linkEditing: boolean): Panel | null {
  if (getEditorMode() !== "visual" || !editor.isEditable) return null;
  if (linkEditing) return "link-edit";
  const inCode = editor.isActive("codeBlock");
  if (selectionIsText(editor) && !inCode) return "format";
  if (editor.state.selection.empty && editor.isActive("link")) return "link-view";
  if (editor.state.selection.empty && isInTable(editor.state)) return "table";
  return null;
}

const FORMAT_BUTTONS: {
  action: FormatAction;
  label: string;
  shortcut: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  isActive: (editor: Editor) => boolean;
}[] = [
  {
    action: "bold",
    label: "Bold",
    shortcut: `${MOD_LABEL}B`,
    icon: BoldIcon,
    isActive: (editor) => editor.isActive("bold"),
  },
  {
    action: "italic",
    label: "Italic",
    shortcut: `${MOD_LABEL}I`,
    icon: ItalicIcon,
    isActive: (editor) => editor.isActive("italic"),
  },
  {
    action: "strike",
    label: "Strikethrough",
    shortcut: `${MOD_LABEL}${SHIFT_LABEL}X`,
    icon: StrikeIcon,
    isActive: (editor) => editor.isActive("strike"),
  },
  {
    action: "code",
    label: "Inline code",
    shortcut: `${MOD_LABEL}E`,
    icon: CodeIcon,
    isActive: (editor) => editor.isActive("code"),
  },
];

const BLOCK_BUTTONS: typeof FORMAT_BUTTONS = [
  {
    action: "heading1",
    label: "Heading 1",
    shortcut: `${MOD_LABEL}${ALT_LABEL}1`,
    icon: (props) => <HeadingIcon level={1} {...props} />,
    isActive: (editor) => editor.isActive("heading", { level: 1 }),
  },
  {
    action: "heading2",
    label: "Heading 2",
    shortcut: `${MOD_LABEL}${ALT_LABEL}2`,
    icon: (props) => <HeadingIcon level={2} {...props} />,
    isActive: (editor) => editor.isActive("heading", { level: 2 }),
  },
  {
    action: "heading3",
    label: "Heading 3",
    shortcut: `${MOD_LABEL}${ALT_LABEL}3`,
    icon: (props) => <HeadingIcon level={3} {...props} />,
    isActive: (editor) => editor.isActive("heading", { level: 3 }),
  },
  {
    action: "bulletList",
    label: "Bulleted list",
    shortcut: `${MOD_LABEL}${SHIFT_LABEL}8`,
    icon: BulletListIcon,
    isActive: (editor) => editor.isActive("bulletList"),
  },
  {
    action: "orderedList",
    label: "Numbered list",
    shortcut: `${MOD_LABEL}${SHIFT_LABEL}7`,
    icon: OrderedListIcon,
    isActive: (editor) => editor.isActive("orderedList"),
  },
  {
    action: "taskList",
    label: "Checklist",
    shortcut: `${MOD_LABEL}${SHIFT_LABEL}9`,
    icon: TaskListIcon,
    isActive: (editor) => editor.isActive("taskList"),
  },
  {
    action: "blockquote",
    label: "Quote",
    shortcut: `${MOD_LABEL}${SHIFT_LABEL}B`,
    icon: QuoteIcon,
    isActive: (editor) => editor.isActive("blockquote"),
  },
  {
    action: "codeBlock",
    label: "Code block",
    shortcut: `${MOD_LABEL}${ALT_LABEL}C`,
    icon: CodeBlockIcon,
    isActive: (editor) => editor.isActive("codeBlock"),
  },
];

function LinkEditor({
  editor,
  onDone,
}: {
  editor: Editor;
  onDone: (restoreFocus: boolean) => void;
}) {
  const initial = String(editor.getAttributes("link").href ?? "");
  const [value, setValue] = useState(initial);
  const [invalid, setInvalid] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, []);

  const submit = () => {
    if (value.trim().length === 0) {
      if (initial) removeLink(editor);
      onDone(true);
      return;
    }
    const href = normalizeHref(value);
    if (href === null) {
      setInvalid(true);
      return;
    }
    applyLink(editor, href);
    onDone(false);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    // The editor sits in a <form>: Enter must not submit the prompt.
    event.stopPropagation();
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      onDone(true);
    }
  };

  return (
    <div className="flex items-center gap-1">
      <input
        ref={inputRef}
        type="text"
        inputMode="url"
        value={value}
        placeholder="Paste or type a link"
        aria-label="Link address"
        aria-invalid={invalid || undefined}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => {
          setValue(event.target.value);
          setInvalid(false);
        }}
        onKeyDown={onKeyDown}
        className={cn(
          "h-7 w-64 min-w-0 rounded-md border border-transparent bg-transparent px-2 text-sm text-foreground outline-none placeholder:text-subtle-foreground",
          invalid && "border-destructive",
        )}
      />
      <ToolButton label="Apply link" icon={CheckIcon} onRun={submit} />
      {initial ? (
        <ToolButton
          label="Remove link"
          icon={UnlinkIcon}
          destructive
          onRun={() => {
            removeLink(editor);
            onDone(false);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * The floating toolbar: formatting for a selection, the link card for a
 * caret inside a link, the link field (Cmd+K), and table controls.
 */
export function MarkdownBubbleMenu({
  editor,
  disabled,
}: {
  editor: Editor;
  disabled: boolean;
}) {
  const navigate = useBbNavigate();
  // The menu lives in <body>; this scope is what applies the plugin's CSS to it.
  const portalScope = usePortalScopeProps();
  const [linkEditing, setLinkEditing] = useState(false);
  const linkEditingRef = useRef(linkEditing);
  linkEditingRef.current = linkEditing;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const refreshMenu = useCallback(() => {
    if (editor.isDestroyed) return;
    editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false));
  }, [editor]);

  const openLinkEditor = useCallback(() => {
    if (getEditorMode() !== "visual") return;
    setLinkEditing(true);
  }, []);

  useEffect(() => onLinkEditorRequest(editor, openLinkEditor), [
    editor,
    openLinkEditor,
  ]);

  useEffect(() => {
    refreshMenu();
  }, [linkEditing, disabled, refreshMenu]);

  const panel = useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current ? currentPanel(current, linkEditing) : null,
  });
  const active = useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current
        ? [...FORMAT_BUTTONS, ...BLOCK_BUTTONS]
            .filter((button) => button.isActive(current))
            .map((button) => button.action)
            .join(" ")
        : "",
  });
  const href = useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current?.isActive("link")
        ? String(current.getAttributes("link").href ?? "")
        : "",
  });

  const finishLinkEditing = (restoreFocus: boolean) => {
    setLinkEditing(false);
    if (restoreFocus) editor.commands.focus();
  };

  const run = (action: FormatAction) => {
    applyFormat(editor, action, openLinkEditor);
  };

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="markdownBubbleMenu"
      updateDelay={120}
      appendTo={() => document.body}
      shouldShow={({ editor: current, view }) => {
        if (disabledRef.current) return false;
        const focused =
          view.hasFocus() ||
          (linkEditingRef.current &&
            document.activeElement?.closest("[data-markdown-bubble]") !== null);
        if (!focused) return false;
        return currentPanel(current, linkEditingRef.current) !== null;
      }}
      options={{
        strategy: "fixed",
        placement: "top",
        offset: 8,
        flip: true,
        shift: { padding: 8 },
        onHide: () => setLinkEditing(false),
      }}
      {...portalScope}
      data-markdown-bubble=""
      className="z-50"
    >
      <div
        role="toolbar"
        aria-label="Formatting"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            finishLinkEditing(true);
          }
        }}
        className="flex items-center gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground backdrop-blur-xl shadow-lift"
      >
        {panel === "format" ? (
          <>
            {FORMAT_BUTTONS.map((button) => (
              <ToolButton
                key={button.action}
                label={button.label}
                shortcut={button.shortcut}
                icon={button.icon}
                active={active.split(" ").includes(button.action)}
                onRun={() => run(button.action)}
              />
            ))}
            <ToolButton
              label="Link"
              shortcut={`${MOD_LABEL}K`}
              icon={LinkIcon}
              active={href.length > 0}
              onRun={openLinkEditor}
            />
            <Divider />
            {BLOCK_BUTTONS.map((button) => (
              <ToolButton
                key={button.action}
                label={button.label}
                shortcut={button.shortcut}
                icon={button.icon}
                active={active.split(" ").includes(button.action)}
                onRun={() => run(button.action)}
              />
            ))}
          </>
        ) : null}
        {panel === "link-edit" ? (
          <LinkEditor editor={editor} onDone={finishLinkEditing} />
        ) : null}
        {panel === "link-view" ? (
          <>
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                if (navigate.openUrl(href)) event.preventDefault();
              }}
              className="max-w-64 truncate px-2 text-sm text-foreground underline-offset-2 hover:underline"
              title={href}
            >
              {href}
            </a>
            <ToolButton
              label="Open link"
              icon={ExternalIcon}
              onRun={() => {
                if (!navigate.openUrl(href)) window.open(href, "_blank", "noopener");
              }}
            />
            <ToolButton
              label="Edit link"
              shortcut={`${MOD_LABEL}K`}
              icon={PencilIcon}
              onRun={openLinkEditor}
            />
            <ToolButton
              label="Remove link"
              icon={UnlinkIcon}
              destructive
              onRun={() => removeLink(editor)}
            />
          </>
        ) : null}
        {panel === "table" ? (
          <>
            <ToolButton
              label="Add row below"
              icon={RowAddIcon}
              onRun={() => editor.chain().focus().addRowAfter().run()}
            />
            <ToolButton
              label="Add column right"
              icon={ColumnAddIcon}
              onRun={() => editor.chain().focus().addColumnAfter().run()}
            />
            <ToolButton
              label="Delete row"
              icon={RowRemoveIcon}
              onRun={() => editor.chain().focus().deleteRow().run()}
            />
            <ToolButton
              label="Delete column"
              icon={ColumnRemoveIcon}
              onRun={() => editor.chain().focus().deleteColumn().run()}
            />
            <Divider />
            <ToolButton
              label="Delete table"
              icon={TrashIcon}
              destructive
              onRun={() => editor.chain().focus().deleteTable().run()}
            />
          </>
        ) : null}
      </div>
    </BubbleMenu>
  );
}
