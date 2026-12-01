# Markdown Composer for BB

Install from the BB plugin store, or with `bb plugin install https://github.com/varartem/bb-plugin-markdown-composer.git`.

## What you get

- **Formatting as you type.** `**bold**`, `*italic*`, `~~strike~~`, `` `code` ``, `#` headings, `-` `*` `+` and `1.` lists, `[ ]` checklists, `>` quotes, `---` rules, fenced code with a language and `| a | b |` tables turn into formatted text the moment you finish the syntax.
- **Lists that behave.** Shift+Enter continues a list or quote and leaves it on an empty item, Tab and Shift+Tab nest items, numbering renumbers itself, and Alt+Enter breaks a line inside an item. Enter still sends.
- **Shortcuts on macOS, Windows and Linux** (Cmd or Ctrl): B, I, Shift+X, E, K for links, Alt+1…6 for headings, Shift+7/8/9 for lists, Shift+B for quotes, Alt+C for code blocks. They follow the physical key, so they work in any keyboard layout.
- **A toolbar on selection**, a link card to open, edit or remove a link, and row and column controls inside tables.
- **Paste that keeps formatting.** Markdown, rich text from browsers and documents, and code copied from VS Code arrive formatted; a URL pasted over selected text links it; Cmd+Shift+V pastes plain text. One Cmd+Z after a paste or a conversion brings back the literal text.
- **Highlighted code** in the colors of your bb code theme.
- **A Markdown source view** from the M↓ button, Cmd+Shift+M or the command palette.

## What the agent receives

The draft is standard GitHub-flavored Markdown, exactly what the source view shows. Text is sent as typed: backslashes, XML tags such as `<context>` and `<url>` stay literal and nothing is escaped. Editing a message you sent earlier shows it with its formatting again.

## How it works

The plugin is bb's own Composer with a Markdown editor inside, so @-mentions, slash commands, attachments, voice input, prompt history, send, queue, steer and other plugins' composer additions work unchanged. It replaces bb's composer under Settings → Appearance → Composer; pick bb's composer there to switch back. Everything runs locally with no account or external service.

## Requirements

bb 0.50 or later.
