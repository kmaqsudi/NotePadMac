<div align="center">

<img src="assets/icon-classic.png" alt="Classic SalmaNotes icon: a notepad and pen" width="120" />&nbsp;&nbsp;&nbsp;<img src="assets/icon-salma.png" alt="Salma SalmaNotes icon: Salma with a notepad and pencil" width="120" />

# SalmaNotes

**A notepad for Mac.**

Fast, tiny and private. Tabs that never get lost, live Markdown, Slack style code blocks, and a Dracula dark mode.

[![Release](https://img.shields.io/github/v/release/kmaqsudi/SalmaNotes?style=flat-square&color=bd93f9&labelColor=282a36)](https://github.com/kmaqsudi/SalmaNotes/releases/latest)
[![macOS 11+](https://img.shields.io/badge/macOS-11%2B-8be9fd?style=flat-square&labelColor=282a36)](#install)
[![License: MIT](https://img.shields.io/badge/license-MIT-50fa7b?style=flat-square&labelColor=282a36)](LICENSE)

<br />

<img src="assets/screenshot.png" alt="SalmaNotes in Dracula dark mode: a file explorer sidebar, four tabs, and a plain-text note with a highlighted Bash code block" width="900" />

<img src="assets/screenshot-light.png" alt="The same window in the light theme" width="900" />

</div>

<br />

## Why SalmaNotes

- **Your tabs are always there.** Quit, crash or restart: every tab comes back, saved or not.
- **Live Markdown.** Paste notes from Claude or Obsidian and tables, headings, bold and `code` render as you go.
- **Slack style code blocks.** Notes stay plain text; drop in a block of Bash, Python or YAML and it's highlighted, with a copy button.
- **A file explorer.** Browse a folder in the sidebar and create files and folders without leaving the app.
- **Auto-save** for files, with find and replace, word wrap and zoom.
- **Dracula dark mode** or a clean light mode, following your Mac's appearance.
- **Two app icons.** The classic notepad or Salma, shown above. Switch in **Settings → App icon**.
- **Private.** No accounts, no telemetry, no network requests.

## Install

```bash
brew tap kmaqsudi/salmanotes https://github.com/kmaqsudi/SalmaNotes
```

```bash
brew trust kmaqsudi/salmanotes
```

```bash
brew install --cask salmanotes
```

Upgrade with `brew upgrade --cask salmanotes`. On older Homebrew, skip `brew trust`.

Or download the DMG for [Apple Silicon](https://github.com/kmaqsudi/SalmaNotes/releases/download/app-v2.4.1/SalmaNotes_2.4.1_aarch64.dmg) or [Intel](https://github.com/kmaqsudi/SalmaNotes/releases/download/app-v2.4.1/SalmaNotes_2.4.1_x64.dmg). Releases aren't notarized; if macOS says the app is damaged, run:

```bash
xattr -cr /Applications/SalmaNotes.app
```

## Live Markdown

Markdown renders where you type it, the way Obsidian's live preview does: tables, headings, bold, italics, `inline code`, links, lists, checkboxes, quotes and callouts. The line your cursor is on shows its raw Markdown so you can edit it, and a table turns back into text while you're inside it. The file itself stays plain Markdown.

<kbd>⌘</kbd>-click a link to open it. Turn rendering off with **View → Render Markdown**.

## Slack style code blocks

Click the code-block button at the right of the menu bar, or press <kbd>⇧</kbd><kbd>⌘</kbd><kbd>C</kbd>. You can also type ` ``` ` and press <kbd>Return</kbd>. Blocks highlight as Bash; hover a block and click its label to switch to Python or YAML.

Blocks are saved as ordinary Markdown fences, so your notes read the same anywhere else:

````text
```python
print("Hello")
```
````

## File explorer

Choose **File → Open Folder…** (<kbd>⇧</kbd><kbd>⌘</kbd><kbd>O</kbd>) and the folder appears in the left sidebar. Click a file to open it. Use the buttons at the top, or right-click, to create a file or folder; a file named without an extension becomes a `.md` note. Hide the sidebar with **View → File Explorer** (<kbd>⇧</kbd><kbd>⌘</kbd><kbd>E</kbd>).

## Saved tabs

SalmaNotes never asks "save changes?". Untitled tabs and unsaved edits are backed up as you type and restored on launch, cursor and all. Saved files reopen fresh from disk. If a file changed on disk under your unsaved edits, you choose which version to keep.

Backups live in `~/Library/Application Support/com.kmaqsudi.notepad/`.

## Shortcuts

| | | | |
| --- | --- | --- | --- |
| New tab | <kbd>⌘</kbd><kbd>N</kbd> | Find | <kbd>⌘</kbd><kbd>F</kbd> |
| Open | <kbd>⌘</kbd><kbd>O</kbd> | Replace | <kbd>⌘</kbd><kbd>H</kbd> |
| Save | <kbd>⌘</kbd><kbd>S</kbd> | Code block | <kbd>⇧</kbd><kbd>⌘</kbd><kbd>C</kbd> |
| Close tab | <kbd>⌘</kbd><kbd>W</kbd> | Reopen closed tab | <kbd>⇧</kbd><kbd>⌘</kbd><kbd>T</kbd> |
| Print | <kbd>⌘</kbd><kbd>P</kbd> | Time and date | <kbd>F5</kbd> |
| Open folder | <kbd>⇧</kbd><kbd>⌘</kbd><kbd>O</kbd> | File explorer | <kbd>⇧</kbd><kbd>⌘</kbd><kbd>E</kbd> |

## Build from source

You need [Node.js](https://nodejs.org) 20.19+, [Rust](https://rustup.rs) and the Xcode command line tools.

```bash
git clone https://github.com/kmaqsudi/SalmaNotes.git
```

```bash
cd SalmaNotes && npm install
```

```bash
npm run tauri dev
```

`npm run tauri build` makes the `.app` and `.dmg`. To publish a release, run `npm run release <version>`; GitHub Actions builds both Macs and updates the Homebrew cask.

<br />

<div align="center">
<sub>MIT licensed. Dark mode colours from <a href="https://draculatheme.com">Dracula</a>.</sub>
</div>
