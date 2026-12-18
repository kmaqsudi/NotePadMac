/**
 * Slack-style code blocks inside an otherwise plain-text document.
 *
 * A code block is stored in the file as an ordinary Markdown fence:
 *
 *     ```bash
 *     echo hello
 *     ```
 *
 * so the file stays plain text that any other editor (or GitHub, or Slack)
 * understands. On screen the fence lines collapse into the top and bottom
 * edges of a bordered, monospaced box, and the code inside is highlighted.
 * Put the cursor on a fence line and its raw ``` text comes back, so it can be
 * edited or deleted like any other text.
 *
 * The rest of the document is Markdown, which markdownPreview.ts renders in
 * place when View → Render Markdown is on, and leaves as typed when it is off.
 */
import { EditorState, Range, Extension, Facet } from '@codemirror/state';
import {
    Decoration,
    DecorationSet,
    EditorView,
    ViewPlugin,
    ViewUpdate,
    WidgetType,
    Command,
} from '@codemirror/view';
import {
    Language,
    LanguageSupport,
    StreamLanguage,
    defineLanguageFacet,
    syntaxHighlighting,
    syntaxTree,
} from '@codemirror/language';
import { parser as markdownParser, parseCode, GFM } from '@lezer/markdown';
import { pythonLanguage } from '@codemirror/lang-python';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { yaml } from '@codemirror/legacy-modes/mode/yaml';
import { classHighlighter } from '@lezer/highlight';
import { insertNewline, insertNewlineAndIndent, isolateHistory } from '@codemirror/commands';
import type { SyntaxNode } from '@lezer/common';

export const shellLanguage = StreamLanguage.define(shell);
const yamlLanguage = StreamLanguage.define(yaml);

/* ------------------------------------------------------------------ */
/* Languages                                                            */
/* ------------------------------------------------------------------ */

type BlockLang = 'bash' | 'python' | 'yaml' | 'mermaid' | 'plain';

/**
 * Maps a fence's info string to a language. An untagged fence is treated as
 * Bash: most blocks pasted into a notepad are shell commands.
 */
export function blockLangFor(info: string): BlockLang {
    const tag = info.trim().toLowerCase();
    if (tag === '' || ['bash', 'sh', 'shell', 'zsh', 'console', 'shell-session'].includes(tag)) {
        return 'bash';
    }
    if (['python', 'py', 'python3', 'py3'].includes(tag)) return 'python';
    if (['yaml', 'yml'].includes(tag)) return 'yaml';
    if (tag === 'mermaid') return 'mermaid';
    return 'plain';
}

function languageForInfo(info: string): Language | null {
    switch (blockLangFor(info)) {
        case 'bash':
            return shellLanguage;
        case 'python':
            return pythonLanguage;
        case 'yaml':
            return yamlLanguage;
        default:
            return null;
    }
}

/**
 * CommonMark plus GitHub's extensions (tables, task lists, strikethrough,
 * autolinks), with Bash, Python or YAML parsed inside fences. The tree also
 * drives the Markdown live preview (markdownPreview.ts). Built on the bare
 * Lezer parser rather than @codemirror/lang-markdown, which would bring in HTML, CSS and JavaScript
 * support and roughly triple the app's bundle.
 */
const proseLanguage = new Language(
    defineLanguageFacet(),
    markdownParser.configure([
        GFM,
        parseCode({ codeParser: (info) => languageForInfo(info)?.parser ?? null }),
    ]),
    [],
    'prose'
);

const LABELS: Record<BlockLang, string> = { bash: 'Bash', python: 'Python', yaml: 'YAML', mermaid: 'Mermaid', plain: 'Plain text' };

/** Clicking the label steps through these, rewriting the fence's info string. */
const NEXT_TAG: Record<BlockLang, string> = { bash: 'python', python: 'yaml', yaml: 'mermaid', mermaid: 'text', plain: '' };

/* ------------------------------------------------------------------ */
/* Finding blocks                                                       */
/* ------------------------------------------------------------------ */

export interface CodeBlock {
    /** Line number of the opening fence. */
    openLine: number;
    /** Line number of the closing fence, or null while it is still unclosed. */
    closeLine: number | null;
    /** Last line that belongs to the block (the closer, or the end of the doc). */
    lastLine: number;
    info: string;
}

function blockFromNode(state: EditorState, node: SyntaxNode): CodeBlock {
    const doc = state.doc;
    const open = doc.lineAt(node.from);
    const last = doc.lineAt(Math.max(node.from, node.to));
    let closeLine: number | null = null;
    const lastChild = node.lastChild;
    if (lastChild && lastChild.name === 'CodeMark' && lastChild.from > open.to) {
        closeLine = doc.lineAt(lastChild.from).number;
    }
    const infoNode = node.getChild('CodeInfo');
    const info = infoNode ? doc.sliceString(infoNode.from, infoNode.to) : '';
    return { openLine: open.number, closeLine, lastLine: last.number, info };
}

/** The code block the given position sits in, if any. */
export function codeBlockAt(state: EditorState, pos: number): CodeBlock | null {
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1);
    while (node && node.name !== 'FencedCode') node = node.parent;
    if (!node) {
        // At the very start of an opener line, resolving leftwards lands on
        // the previous line; try rightwards too.
        node = syntaxTree(state).resolveInner(pos, 1);
        while (node && node.name !== 'FencedCode') node = node.parent;
    }
    return node ? blockFromNode(state, node) : null;
}

/* ------------------------------------------------------------------ */
/* Decorations                                                          */
/* ------------------------------------------------------------------ */

/** The code inside a block, without its fences. */
function blockCode(state: EditorState, openFrom: number): string {
    const block = codeBlockAt(state, openFrom);
    if (!block) return '';
    const doc = state.doc;
    const first = block.openLine + 1;
    const last = block.closeLine !== null ? block.closeLine - 1 : block.lastLine;
    if (last < first) return '';
    return doc.sliceString(doc.line(first).from, doc.line(last).to);
}

async function copyText(text: string, view: EditorView) {
    try {
        await navigator.clipboard.writeText(text);
        return;
    } catch {
        // Older WebKit: copy through a hidden field, then give focus back.
    }
    const field = document.createElement('textarea');
    field.value = text;
    field.style.cssText = 'position:fixed;top:-1000px;opacity:0';
    document.body.appendChild(field);
    field.select();
    document.execCommand('copy');
    field.remove();
    view.focus();
}

const COPY_ICON =
    '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';
const CHECK_ICON =
    '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';

/** Top-right of a block: the language label and a copy button. */
class BlockTools extends WidgetType {
    constructor(readonly lang: BlockLang, readonly openFrom: number) {
        super();
    }

    eq(other: BlockTools) {
        return other.lang === this.lang && other.openFrom === this.openFrom;
    }

    toDOM(view: EditorView) {
        const tools = document.createElement('span');
        tools.className = 'cm-cb-tools';

        const label = document.createElement('button');
        label.className = 'cm-cb-label';
        label.type = 'button';
        label.textContent = LABELS[this.lang];
        label.title = 'Change language';
        label.addEventListener('mousedown', (e) => {
            // Keep the editor's focus and selection where they are.
            e.preventDefault();
            e.stopPropagation();
            setFenceTag(view, this.openFrom, NEXT_TAG[this.lang]);
        });

        const copy = document.createElement('button');
        copy.className = 'cm-cb-copy';
        copy.type = 'button';
        copy.title = 'Copy code';
        copy.setAttribute('aria-label', 'Copy code');
        copy.innerHTML = COPY_ICON;
        let timer = 0;
        copy.addEventListener('mousedown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            void copyText(blockCode(view.state, this.openFrom), view).then(() => {
                copy.innerHTML = CHECK_ICON + '<span>Copied</span>';
                copy.classList.add('copied');
                clearTimeout(timer);
                timer = window.setTimeout(() => {
                    copy.innerHTML = COPY_ICON;
                    copy.classList.remove('copied');
                }, 1500);
            });
        });

        tools.append(label, copy);
        return tools;
    }

    ignoreEvent() {
        return true;
    }
}

/** Rewrites the info string after an opening fence. */
function setFenceTag(view: EditorView, openFrom: number, tag: string) {
    const line = view.state.doc.lineAt(openFrom);
    const m = /^(\s*`{3,})(.*)$/.exec(line.text);
    if (!m) return;
    const from = line.from + m[1].length;
    // Its own undo step, not merged with nearby typing.
    view.dispatch({
        changes: { from, to: line.to, insert: tag },
        annotations: isolateHistory.of('full'),
        userEvent: 'input',
    });
}

const hiddenFence = Decoration.replace({});

function lineClass(cls: string, number?: number) {
    return number === undefined
        ? Decoration.line({ class: cls })
        : Decoration.line({ class: cls, attributes: { 'data-ln': String(number) } });
}

function selectionTouchesLine(state: EditorState, from: number, to: number) {
    return state.selection.ranges.some((r) => r.from <= to && r.to >= from);
}

function buildDecorations(view: EditorView): DecorationSet {
    const { state } = view;
    const doc = state.doc;
    const decos: Range<Decoration>[] = [];
    const seen = new Set<number>();
    const tree = syntaxTree(state);

    for (const { from, to } of view.visibleRanges) {
        tree.iterate({
            from,
            to,
            enter: (node) => {
                if (node.name !== 'FencedCode') return;
                if (seen.has(node.from)) return false;
                seen.add(node.from);

                const block = blockFromNode(state, node.node);
                const lang = blockLangFor(block.info);

                for (let n = block.openLine; n <= block.lastLine; n++) {
                    const line = doc.line(n);
                    const isOpen = n === block.openLine;
                    const isClose = n === block.closeLine;
                    const isFence = isOpen || isClose;
                    const reveal = isFence && view.hasFocus
                        ? selectionTouchesLine(state, line.from, line.to)
                        : false;

                    let cls = 'cm-cb-line';
                    if (isOpen) cls += ' cm-cb-first';
                    if (n === block.lastLine) cls += ' cm-cb-last';
                    if (isFence && !reveal) cls += ' cm-cb-fence';
                    if (isFence && reveal) cls += ' cm-cb-fence-open';
                    // Code lines are numbered from 1; the number is drawn by CSS
                    // from data-ln, so it is never part of the text or a copy.
                    decos.push(lineClass(cls, isFence ? undefined : n - block.openLine).range(line.from));

                    if (isFence && !reveal && line.length > 0) {
                        decos.push(hiddenFence.range(line.from, line.to));
                    }
                    if (isOpen) {
                        decos.push(
                            Decoration.widget({ widget: new BlockTools(lang, line.from), side: 1 }).range(line.to)
                        );
                    }
                }
                return false;
            },
        });
    }
    return Decoration.set(decos, true);
}

const codeBlockDecorations = ViewPlugin.fromClass(
    class {
        decorations: DecorationSet;

        constructor(view: EditorView) {
            this.decorations = buildDecorations(view);
        }

        update(u: ViewUpdate) {
            if (
                u.docChanged ||
                u.selectionSet ||
                u.viewportChanged ||
                u.focusChanged ||
                syntaxTree(u.startState) !== syntaxTree(u.state)
            ) {
                this.decorations = buildDecorations(u.view);
            }
        }
    },
    { decorations: (v) => v.decorations }
);

/* ------------------------------------------------------------------ */
/* Commands                                                             */
/* ------------------------------------------------------------------ */

const FENCE_LINE = /^\s{0,3}`{3,}[\w+.#-]*\s*$/;

/**
 * Enter in prose mode:
 * - right after typing ``` (or ```python) on its own line, closes the block
 *   and drops the cursor inside it, like Slack;
 * - inside a block, keeps the current line's indentation;
 * - anywhere else, a plain newline, as before.
 */
const proseEnter: Command = (view) => {
    const { state } = view;
    const sel = state.selection.main;
    if (!sel.empty || state.selection.ranges.length > 1) return insertNewline(view);
    const line = state.doc.lineAt(sel.head);

    if (sel.head === line.to && FENCE_LINE.test(line.text)) {
        const block = codeBlockAt(state, line.to);
        if (block && block.openLine === line.number && block.closeLine === null) {
            const indent = /^\s*/.exec(line.text)![0];
            view.dispatch({
                changes: { from: line.to, insert: `\n${indent}\n${indent}\`\`\`` },
                selection: { anchor: line.to + 1 + indent.length },
                scrollIntoView: true,
                userEvent: 'input',
            });
            return true;
        }
    }

    const block = codeBlockAt(state, sel.head);
    if (block && line.number > block.openLine && line.number !== block.closeLine) {
        const indent = /^[ \t]*/.exec(line.text)![0].slice(0, sel.head - line.from);
        view.dispatch(state.replaceSelection('\n' + indent), { scrollIntoView: true, userEvent: 'input' });
        return true;
    }

    if (continueList(view)) return true;
    return insertNewline(view);
};

/** A list item or quote line: indentation, then the marker and its space. */
const LIST_ITEM = /^(\s*)(?:([-*+])\s+\[[ xX]\]\s+|([-*+])\s+|(\d+)([.)])\s+|(>)\s?)/;

/**
 * Enter in a list starts the next item: a new unchecked box after a
 * checklist item, the next number after a numbered one, another bullet or
 * quote line. Enter on an item with nothing in it ends the list instead.
 */
function continueList(view: EditorView): boolean {
    const { state } = view;
    const head = state.selection.main.head;
    const line = state.doc.lineAt(head);
    const m = LIST_ITEM.exec(line.text);
    if (!m) return false;
    const prefixEnd = line.from + m[0].length;
    if (head < prefixEnd) return false;
    const indent = m[1];

    if (line.text.slice(m[0].length).trim() === '') {
        // Empty item: drop its marker and leave a plain line.
        view.dispatch({
            changes: { from: line.from, to: line.to, insert: '' },
            selection: { anchor: line.from },
            scrollIntoView: true,
            userEvent: 'delete',
        });
        return true;
    }

    let next: string;
    if (m[2]) next = `${m[2]} [ ] `;
    else if (m[3]) next = `${m[3]} `;
    else if (m[4]) next = `${Number(m[4]) + 1}${m[5]} `;
    else next = '> ';
    // Splitting an item: the spaces at the split don't carry into the new one.
    const spaces = /^[ \t]*/.exec(state.sliceDoc(head, line.to))![0].length;
    const insert = '\n' + indent + next;
    view.dispatch({
        changes: { from: head, to: head + spaces, insert },
        selection: { anchor: head + insert.length },
        scrollIntoView: true,
        userEvent: 'input',
    });
    return true;
}

/**
 * The code-block button. Inside a block, removes its fences. Otherwise wraps
 * the selected lines (or the current line) in a block, or, on an empty line,
 * opens an empty block with the cursor inside.
 */
export const toggleCodeBlock: Command = (view) => {
    const { state } = view;
    if (!state.facet(proseModeFacet)) return false;
    const doc = state.doc;
    const sel = state.selection.main;

    const block = codeBlockAt(state, sel.head);
    if (block) {
        const open = doc.line(block.openLine);
        const changes: { from: number; to: number }[] = [];
        if (block.closeLine !== null) {
            const close = doc.line(block.closeLine);
            if (block.closeLine === block.openLine + 1) {
                changes.push({ from: open.from, to: Math.min(close.to + 1, doc.length) });
            } else {
                changes.push({ from: open.from, to: open.to + 1 });
                changes.push({ from: close.from - 1, to: close.to });
            }
        } else {
            changes.push({ from: open.from, to: Math.min(open.to + 1, doc.length) });
        }
        view.dispatch({ changes, userEvent: 'input', scrollIntoView: true });
        return true;
    }

    const first = doc.lineAt(sel.from);
    let last = doc.lineAt(sel.to);
    if (!sel.empty && sel.to === last.from && last.number > first.number) {
        last = doc.line(last.number - 1);
    }

    if (sel.empty && first.length === 0) {
        view.dispatch({
            changes: { from: first.from, insert: '```\n\n```' },
            selection: { anchor: first.from + 4 },
            userEvent: 'input',
            scrollIntoView: true,
        });
        return true;
    }

    view.dispatch({
        changes: [
            { from: first.from, insert: '```\n' },
            { from: last.to, insert: '\n```' },
        ],
        userEvent: 'input',
        scrollIntoView: true,
    });
    return true;
};

/* ------------------------------------------------------------------ */
/* Modes                                                                */
/* ------------------------------------------------------------------ */

/** True when the document is prose with embedded code blocks. */
const proseModeFacet = Facet.define<boolean, boolean>({
    combine: (values) => values.some(Boolean),
});

export type DocMode = 'prose' | 'bash' | 'python';

/**
 * Picks how a whole document is treated. Files that are themselves scripts
 * (by extension, or by a shebang on line one) are highlighted throughout;
 * everything else is prose with optional code blocks.
 */
export function docModeFor(filePath: string | null, content: string): DocMode {
    const name = (filePath ?? '').toLowerCase();
    if (/\.(py|pyw|pyi)$/.test(name)) return 'python';
    if (/\.(sh|bash|zsh|ksh|command)$/.test(name) || /(^|\/)\.(bashrc|bash_profile|zshrc|profile)$/.test(name)) {
        return 'bash';
    }
    const nl = content.indexOf('\n');
    const firstLine = nl === -1 ? content : content.slice(0, nl);
    if (firstLine.startsWith('#!')) {
        if (/python/.test(firstLine)) return 'python';
        if (/\b(ba|z|k|da)?sh\b/.test(firstLine)) return 'bash';
    }
    return 'prose';
}

/** Everything language-related for a document in the given mode. */
export function languageExtensions(mode: DocMode): Extension {
    const highlight = syntaxHighlighting(classHighlighter);
    switch (mode) {
        case 'python':
            return [
                new LanguageSupport(pythonLanguage),
                highlight,
                EditorView.editorAttributes.of({ class: 'cm-codefile' }),
            ];
        case 'bash':
            return [shellLanguage, highlight, EditorView.editorAttributes.of({ class: 'cm-codefile' })];
        default:
            return [
                proseModeFacet.of(true),
                proseLanguage,
                highlight,
                codeBlockDecorations,
            ];
    }
}

/** Enter behaviour per mode; goes in a keymap at high precedence. */
export const smartEnter: Command = (view) => {
    if (view.state.facet(proseModeFacet)) return proseEnter(view);
    return insertNewlineAndIndent(view);
};
