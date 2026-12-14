<div align="center">

<img src="Logo/night-pad.svg" alt="NotepadMac icon" width="140" />

# NotepadMac

**A fast, lightweight notepad for macOS, with a dark mode in the official Dracula colours.**

Built with Tauri, React and TypeScript. Small download, native speed, no telemetry.

[![Release](https://img.shields.io/github/v/release/kmaqsudi/NotePadMac?style=for-the-badge&color=bd93f9&labelColor=282a36&logo=github&logoColor=f8f8f2)](https://github.com/kmaqsudi/NotePadMac/releases/latest)
[![Homebrew](https://img.shields.io/badge/brew-install-ff79c6?style=for-the-badge&labelColor=282a36&logo=homebrew&logoColor=f8f8f2)](#-install)
[![macOS](https://img.shields.io/badge/macOS-11%2B-8be9fd?style=for-the-badge&labelColor=282a36&logo=apple&logoColor=f8f8f2)](#-install)
[![License](https://img.shields.io/badge/license-MIT-50fa7b?style=for-the-badge&labelColor=282a36)](LICENSE)

<br />

<img src="assets/dracula/editor-menu.jpg" alt="NotepadMac in Dracula dark mode, with the Edit menu open" width="820" />

</div>

---

## 🧛 Dracula dark mode

Dark mode follows the [Dracula](https://draculatheme.com) spec: every surface, border, selection, caret and accent comes from the official palette.

| Swatch | Name | Hex | Used for |
| :---: | --- | --- | --- |
| ![](https://img.shields.io/badge/-%20%20%20%20-282a36?style=flat-square) | Background | `#282a36` | Editor page, active tab |
| ![](https://img.shields.io/badge/-%20%20%20%20-21222c?style=flat-square) | Background (dark) | `#21222c` | Title bar, chrome |
| ![](https://img.shields.io/badge/-%20%20%20%20-191a21?style=flat-square) | Background (darker) | `#191a21` | Window ground, menu bar, scrims |
| ![](https://img.shields.io/badge/-%20%20%20%20-44475a?style=flat-square) | Current Line | `#44475a` | Text selection, hover, pressed |
| ![](https://img.shields.io/badge/-%20%20%20%20-f8f8f2?style=flat-square) | Foreground | `#f8f8f2` | Text |
| ![](https://img.shields.io/badge/-%20%20%20%20-6272a4?style=flat-square) | Comment | `#6272a4` | Muted text, borders, scrollbars |
| ![](https://img.shields.io/badge/-%20%20%20%20-bd93f9?style=flat-square) | Purple | `#bd93f9` | Accent, caret, toggles, menus |
| ![](https://img.shields.io/badge/-%20%20%20%20-ff79c6?style=flat-square) | Pink | `#ff79c6` | Background glow |
| ![](https://img.shields.io/badge/-%20%20%20%20-8be9fd?style=flat-square) | Cyan | `#8be9fd` | Background glow |
| ![](https://img.shields.io/badge/-%20%20%20%20-50fa7b?style=flat-square) | Green | `#50fa7b` | "Saved" status |
| ![](https://img.shields.io/badge/-%20%20%20%20-ff5555?style=flat-square) | Red | `#ff5555` | Save errors |
| ![](https://img.shields.io/badge/-%20%20%20%20-ffb86c?style=flat-square) | Orange | `#ffb86c` | Support icon |
| ![](https://img.shields.io/badge/-%20%20%20%20-f1fa8c?style=flat-square) | Yellow | `#f1fa8c` | Donate button |

Pick **Settings → App theme → Dark**, or leave it on **Use system setting** to follow macOS.

<div align="center">
<img src="assets/dracula/settings.jpg" alt="Settings sheet in Dracula dark mode" width="640" />
</div>

---

## ✨ Features

<table>
<tr>
<td width="50%" valign="top">

**✍️ Editing**
- Tabs, with drag-to-reorder
- Find and Replace
- Undo / Redo
- Word wrap
- Insert time and date (<kbd>F5</kbd>)
- Zoom in and out
- Slack style code blocks, with Bash and Python highlighting
- `.sh` and `.py` files (or a `#!` line) highlighted throughout

</td>
<td width="50%" valign="top">

**💾 Files**
- Auto-save for tabs that have a file
- Saved tabs: every tab, saved or not, comes back after a quit or crash
- Detects encoding and line endings
- Opens `.txt`, `.md`, `.json`, `.yaml`, `.log`, source files and more
- Print, with page options

</td>
</tr>
<tr>
<td width="50%" valign="top">

**🎨 Look and feel**
- Dracula dark mode and a clean light mode
- Follows the macOS appearance setting
- Any installed font, any size
- Translucent, native-feeling window chrome

</td>
<td width="50%" valign="top">

**🔒 Private by design**
- No network requests
- No accounts, no telemetry
- Strict Content Security Policy
- File access limited to what you open

</td>
</tr>
</table>

---

## 📦 Install

### Homebrew (recommended)

```bash
brew tap kmaqsudi/notepadmac https://github.com/kmaqsudi/NotePadMac
```

```bash
brew trust kmaqsudi/notepadmac
```

```bash
brew install --cask notepadmac
```

> [!TIP]
> Recent Homebrew versions only load casks from taps you have trusted, which is what the `brew trust` step does. On older Homebrew that command doesn't exist; just skip it.

Update later with `brew upgrade --cask notepadmac`, remove with `brew uninstall --cask notepadmac`.

### Direct download

| Mac | Download |
| --- | --- |
| Apple Silicon (M1 and later) | [NotepadMac_2.0.2_aarch64.dmg](https://github.com/kmaqsudi/NotePadMac/releases/download/app-v2.0.3/NotepadMac_2.0.3_aarch64.dmg) |
| Intel | [NotepadMac_2.0.2_x64.dmg](https://github.com/kmaqsudi/NotePadMac/releases/download/app-v2.0.3/NotepadMac_2.0.3_x64.dmg) |

> [!NOTE]
> Releases are not notarized by Apple. The Homebrew cask clears the quarantine flag for you. If you install from the DMG and macOS says the app "is damaged" or "can't be opened", run:
>
> ```bash
> xattr -cr /Applications/NotepadMac.app
> ```

## 🧩 Slack style code blocks

Text stays plain text. When you want code in a note, click the **code block** button at the right of the menu bar (or press <kbd>⇧</kbd> <kbd>⌘</kbd> <kbd>C</kbd>), the way you would in Slack. You get a bordered, monospaced box, and what you type inside it is highlighted.

- On an empty line, the button opens an empty block with the cursor inside.
- With text selected, or on a line of text, it wraps those lines in a block.
- Inside a block, it turns the block back into plain text.
- Typing ` ``` ` on its own line and pressing <kbd>Return</kbd> also opens a block.

<div align="center">
<img src="assets/code-blocks/code-blocks-dark.png" alt="A Slack style code block with a Python snippet, in Dracula dark mode" width="760" />
</div>

Blocks are highlighted as **Bash** unless you say otherwise. Hover a block and click the label in its top-right corner to switch between Bash, Python and plain text.

In the file, a block is saved as an ordinary Markdown fence, so it still reads correctly in any other editor, on GitHub or pasted into Slack:

````text
Slack style code block
```python
def greet(name: str) -> str:
    return f"Hello, {name}!"
```
````

Put the cursor on a block's top or bottom edge to see and edit the ` ``` ` line.

## 💾 Saved tabs

Like Notepad++, NotepadMac never asks "save changes?" when you quit. Every tab comes back exactly as you left it, including untitled scratch tabs and unsaved edits to files, with the cursor where it was.

- **Untitled tabs and unsaved edits** are backed up half a second after you stop typing, when you switch away from the app, and as you quit.
- **Saved files** are read fresh from disk on launch, so changes made elsewhere show up.
- **If a file changes on disk** while you have unsaved edits to it, NotepadMac shows your edits and asks whether to keep them or load the file instead.
- **A saved file that has been deleted** is dropped from the tab list on launch, since there is nothing left to restore.

Everything lives in `~/Library/Application Support/com.kmaqsudi.notepad/`: `session.json` holds the tab list, and `backup/` holds one text file per unsaved tab. Each write goes to a temporary file first and is then renamed into place, so a crash can't leave a half-written backup. If `session.json` is ever unreadable, it and its backups are set aside with an `-unreadable-` suffix, not deleted.

---

## ⌨️ Keyboard shortcuts

| Action | Shortcut | | Action | Shortcut |
| --- | --- | --- | --- | --- |
| New tab | <kbd>⌘</kbd> <kbd>N</kbd> | | Find | <kbd>⌘</kbd> <kbd>F</kbd> |
| Open | <kbd>⌘</kbd> <kbd>O</kbd> | | Replace | <kbd>⌘</kbd> <kbd>H</kbd> |
| Save | <kbd>⌘</kbd> <kbd>S</kbd> | | Undo | <kbd>⌘</kbd> <kbd>Z</kbd> |
| Save as | <kbd>⇧</kbd> <kbd>⌘</kbd> <kbd>S</kbd> | | Redo | <kbd>⇧</kbd> <kbd>⌘</kbd> <kbd>Z</kbd> |
| Print | <kbd>⌘</kbd> <kbd>P</kbd> | | Zoom in / out | <kbd>⌘</kbd> <kbd>+</kbd> / <kbd>⌘</kbd> <kbd>-</kbd> |
| Close tab | <kbd>⌘</kbd> <kbd>W</kbd> | | Reset zoom | <kbd>⌘</kbd> <kbd>0</kbd> |
| Time / date | <kbd>F5</kbd> | | Select all | <kbd>⌘</kbd> <kbd>A</kbd> |
| Code block | <kbd>⇧</kbd> <kbd>⌘</kbd> <kbd>C</kbd> | | | |

---

## 🛠️ Build from source

You need [Node.js](https://nodejs.org) 20.19 or later, [Rust](https://rustup.rs), and the Xcode command line tools.

```bash
git clone https://github.com/kmaqsudi/NotePadMac.git
```

```bash
cd NotePadMac && npm install
```

```bash
npm run tauri dev
```

To make a release build (`.app` and `.dmg` in `src-tauri/target/release/bundle/`):

```bash
npm run tauri build
```

### Releasing

```bash
npm run release 2.0.3
```

This bumps the version everywhere, tags `app-v2.0.3` and pushes. GitHub Actions then builds the Apple Silicon and Intel DMGs, publishes the release, and updates the Homebrew cask with the new checksums.

---

## 🧱 Project layout

```
src/              React + TypeScript frontend
  components/     Editor, tabs, menus, settings, dialogs
  hooks/          Theme, shortcuts, file operations, auto-save
  stores/         Zustand state (editor tabs, settings)
  App.css         Design tokens, including the Dracula palette
src-tauri/        Rust backend (file I/O, sessions, fonts)
Casks/            Homebrew cask
scripts/          Release helpers
```

---

<div align="center">

Released under the [MIT License](LICENSE).

<sub>Dark mode colours from the <a href="https://draculatheme.com">Dracula</a> palette.</sub>

</div>
