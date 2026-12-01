---
name: markdown-composer
description: How the Markdown Composer plugin formats the BB message box, its shortcuts, and how it sends Markdown. Use when a user asks about visual Markdown editing in the composer, its keyboard shortcuts, the Markdown source view, or why a message was sent with particular Markdown.
---

# Markdown Composer

The plugin replaces bb's message box (Settings → Appearance → Composer) with a
copy of bb's own composer whose editor formats Markdown as you type. Mentions,
slash commands, attachments, voice input, history and send/queue/steer work
exactly as in bb's composer.

## What is sent

The draft is always standard Markdown (GFM): what the agent receives is the
Markdown shown by the source view. Text is sent as typed: backslashes, HTML or
XML tags and `<url>` stay literal, nothing is escaped.

## Keys (Cmd on macOS, Ctrl on Windows/Linux)

- Enter sends; Shift+Enter starts a new line, continues a list or quote, and on
  an empty list item leaves the list (outdents a nested one).
- Alt/Option+Enter: line break inside a list item, quote or table cell.
- Tab / Shift+Tab: indent / outdent list items; move between table cells.
- Cmd+B bold, Cmd+I italic, Cmd+Shift+X strikethrough, Cmd+E inline code,
  Cmd+K link (edit or remove it from the link card).
- Cmd+Alt+1…6 headings, Cmd+Alt+0 text, Cmd+Shift+7/8/9 numbered, bulleted and
  check lists, Cmd+Shift+B quote, Cmd+Alt+C code block.
- Cmd+Shift+V pastes plain text; Cmd+Shift+M (or the M↓ button, or the command
  palette entry "Toggle Markdown source") switches to the Markdown source.
- Cmd+Z right after a conversion or a Markdown paste restores the literal text.

## Typing Markdown

`**bold**`, `*italic*`, `~~strike~~`, `` `code` ``, `# `…`###### `, `- `/`* `/`+ `,
`1. `, `[ ] `, `> `, `---`, ```` ```lang ```` + space or Shift+Enter, and
`| a | b |` + Shift+Enter (starts a table) convert as you type. URLs become
links; pasting a URL over selected text links it.

## Settings

The plugin has no settings. Choose the composer under Settings → Appearance →
Composer; disabling the plugin restores bb's composer.
