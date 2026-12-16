/**
 * Markdown formatting commands for the toolbar and ⌘B / ⌘I / ⌘U / ⌘K.
 *
 * Each one toggles: run it on text that already has the formatting and the
 * formatting comes off. Everything stays plain Markdown in the file.
 */
import { ChangeSpec, EditorSelection, EditorState, Line } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';

export type InlineFormat = 'bold' | 'italic' | 'underline' | 'strike' | 'highlight' | 'code';
export type LineFormat = 'h1' | 'h2' | 'h3' | 'bullet' | 'number' | 'task' | 'quote';

const MARKS: Record<InlineFormat, [string, string]> = {
    bold: ['**', '**'],
    italic: ['*', '*'],
    underline: ['<u>', '</u>'],
    strike: ['~~', '~~'],
    highlight: ['==', '=='],
    code: ['`', '`'],
};

/** Syntax nodes for the formats the Markdown parser knows about. */
const NODE_FOR: Partial<Record<InlineFormat, string>> = {
    bold: 'StrongEmphasis',
    italic: 'Emphasis',
    strike: 'Strikethrough',
    code: 'InlineCode',
};

function ancestor(state: EditorState, from: number, to: number, name: string): SyntaxNode | null {
    for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(from, 1); n; n = n.parent) {
        if (n.name === name && n.from <= from && n.to >= to) return n;
    }
    // At the very end of the node, resolving to the right misses it.
    for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(from, -1); n; n = n.parent) {
        if (n.name === name && n.from <= from && n.to >= to) return n;
    }
    return null;
}

/**
 * The open and close marks of a formatted span: either a syntax node from the
 * parser, or (for == and <u>, which it doesn't parse) a match on the line.
 */
function spanAround(state: EditorState, from: number, to: number, fmt: InlineFormat): { open: [number, number]; close: [number, number] } | null {
    const nodeName = NODE_FOR[fmt];
    if (nodeName) {
        const node = ancestor(state, from, to, nodeName);
        if (!node) return null;
        const markName = fmt === 'code' ? 'CodeMark' : fmt === 'strike' ? 'StrikethroughMark' : 'EmphasisMark';
        const marks = node.getChildren(markName);
        if (marks.length < 2) return null;
        const first = marks[0];
        const last = marks[marks.length - 1];
        return { open: [first.from, first.to], close: [last.from, last.to] };
    }
    const [open, close] = MARKS[fmt];
    const line = state.doc.lineAt(from);
    if (state.doc.lineAt(to).number !== line.number) return null;
    const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    const re = new RegExp(`${esc(open)}.*?${esc(close)}`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(line.text))) {
        const start = line.from + m.index;
        const end = start + m[0].length;
        if (start <= from && end >= to) {
            return { open: [start, start + open.length], close: [end - close.length, end] };
        }
        if (start > to) break;
    }
    return null;
}

export function isInlineActive(state: EditorState, fmt: InlineFormat): boolean {
    const { from, to } = state.selection.main;
    if (spanAround(state, from, to, fmt)) return true;
    // A selection that is exactly a formatted span, marks included.
    const [open, close] = MARKS[fmt];
    const text = state.sliceDoc(from, to);
    return text.length >= open.length + close.length && text.startsWith(open) && text.endsWith(close) && !(fmt === 'italic' && text.startsWith('**') && !text.startsWith('***'));
}

export function toggleInline(view: EditorView, fmt: InlineFormat): boolean {
    const { state } = view;
    const sel = state.selection.main;
    const [open, close] = MARKS[fmt];

    // Selection includes the marks: strip them.
    const text = state.sliceDoc(sel.from, sel.to);
    if (
        text.length >= open.length + close.length &&
        text.startsWith(open) &&
        text.endsWith(close) &&
        !(fmt === 'italic' && text.startsWith('**') && !text.startsWith('***'))
    ) {
        const inner = text.slice(open.length, text.length - close.length);
        view.dispatch({
            changes: { from: sel.from, to: sel.to, insert: inner },
            selection: EditorSelection.range(sel.from, sel.from + inner.length),
            userEvent: 'input.format',
        });
        return true;
    }

    // Inside a formatted span: remove its marks.
    const span = spanAround(state, sel.from, sel.to, fmt);
    if (span) {
        const changes: ChangeSpec[] = [
            { from: span.open[0], to: span.open[1] },
            { from: span.close[0], to: span.close[1] },
        ];
        const cs = state.changes(changes);
        view.dispatch({
            changes: cs,
            selection: EditorSelection.range(cs.mapPos(sel.anchor, 1), cs.mapPos(sel.head, 1)),
            userEvent: 'input.format',
        });
        return true;
    }

    if (sel.empty) {
        // A word under the cursor gets wrapped; otherwise an empty pair goes
        // in with the cursor between the marks.
        const word = state.wordAt(sel.head);
        if (word && word.from < sel.head && word.to > sel.head) {
            view.dispatch({
                changes: [
                    { from: word.from, insert: open },
                    { from: word.to, insert: close },
                ],
                selection: EditorSelection.cursor(sel.head + open.length),
                userEvent: 'input.format',
            });
            return true;
        }
        view.dispatch({
            changes: { from: sel.head, insert: open + close },
            selection: EditorSelection.cursor(sel.head + open.length),
            userEvent: 'input.format',
        });
        return true;
    }

    // Keep surrounding spaces outside the marks: "**word** " not "**word **".
    let from = sel.from;
    let to = sel.to;
    while (from < to && /\s/.test(state.sliceDoc(from, from + 1))) from++;
    while (to > from && /\s/.test(state.sliceDoc(to - 1, to))) to--;
    view.dispatch({
        changes: [
            { from, insert: open },
            { from: to, insert: close },
        ],
        selection: EditorSelection.range(from + open.length, to + open.length),
        userEvent: 'input.format',
    });
    return true;
}

/* ------------------------------------------------------------------ */
/* Line formats                                                         */
/* ------------------------------------------------------------------ */

const HEADING = /^(#{1,6})\s+/;
const QUOTE = /^>\s?/;
/** Bullet, number or task prefix, after any indentation. */
const LIST = /^(\s*)(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)/;

function lineFormatOf(text: string): LineFormat | null {
    const h = HEADING.exec(text);
    if (h) return h[1].length <= 3 ? (`h${h[1].length}` as LineFormat) : null;
    if (QUOTE.test(text)) return 'quote';
    const l = LIST.exec(text);
    if (l) {
        const mark = text.slice(l[1].length);
        if (/^[-*+]\s+\[[ xX]\]/.test(mark)) return 'task';
        if (/^\d/.test(mark)) return 'number';
        return 'bullet';
    }
    return null;
}

function selectedLines(state: EditorState): Line[] {
    const { from, to } = state.selection.main;
    const first = state.doc.lineAt(from).number;
    let last = state.doc.lineAt(to).number;
    // A selection ending at the very start of a line doesn't take that line.
    if (last > first && state.doc.line(last).from === to) last--;
    const out: Line[] = [];
    for (let n = first; n <= last; n++) out.push(state.doc.line(n));
    return out;
}

export function isLineActive(state: EditorState, fmt: LineFormat): boolean {
    const line = state.doc.lineAt(state.selection.main.head);
    return lineFormatOf(line.text) === fmt;
}

/** Length of the prefix of this kind (heading, quote or list mark) a line has. */
function prefixLength(text: string, kind: 'heading' | 'quote' | 'list'): number {
    const re = kind === 'heading' ? HEADING : kind === 'quote' ? QUOTE : LIST;
    const m = re.exec(text);
    if (!m) return 0;
    // Lists keep their indentation.
    return kind === 'list' ? m[0].length - m[1].length : m[0].length;
}

export function toggleLine(view: EditorView, fmt: LineFormat): boolean {
    const { state } = view;
    const lines = selectedLines(state);
    const nonBlank = lines.filter((l) => l.text.trim() !== '');
    const targets = nonBlank.length ? nonBlank : lines;
    const allHave = targets.every((l) => lineFormatOf(l.text) === fmt);
    const kind = fmt.startsWith('h') ? 'heading' : fmt === 'quote' ? 'quote' : 'list';

    const changes: ChangeSpec[] = [];
    let counter = 1;
    for (const l of targets) {
        const indent = kind === 'list' ? /^\s*/.exec(l.text)![0].length : 0;
        // Whatever line format is there now goes; a heading replaces a
        // list mark and so on.
        let strip = 0;
        let stripFrom = l.from;
        if (HEADING.test(l.text)) strip = prefixLength(l.text, 'heading');
        else if (QUOTE.test(l.text) && kind !== 'quote') strip = 0;
        else if (QUOTE.test(l.text)) strip = prefixLength(l.text, 'quote');
        if (!strip && LIST.test(l.text)) {
            strip = prefixLength(l.text, 'list');
            stripFrom = l.from + /^\s*/.exec(l.text)![0].length;
        }
        let insert = '';
        if (!allHave) {
            switch (fmt) {
                case 'h1': insert = '# '; break;
                case 'h2': insert = '## '; break;
                case 'h3': insert = '### '; break;
                case 'bullet': insert = '- '; break;
                case 'task': insert = '- [ ] '; break;
                case 'number': insert = `${counter++}. `; break;
                case 'quote': insert = '> '; break;
            }
        }
        const at = kind === 'list' && !strip ? l.from + indent : stripFrom;
        changes.push({ from: at, to: at + strip, insert });
    }
    const cs = state.changes(changes);
    const sel = state.selection.main;
    view.dispatch({
        changes: cs,
        selection: sel.empty
            ? EditorSelection.cursor(Math.max(cs.mapPos(sel.head, 1), state.doc.lineAt(sel.head).from))
            : EditorSelection.range(cs.mapPos(sel.from, -1), cs.mapPos(sel.to, 1)),
        userEvent: 'input.format',
    });
    return true;
}

/* ------------------------------------------------------------------ */
/* Inserts                                                              */
/* ------------------------------------------------------------------ */

/** [text](url), with "url" selected for typing over. */
export function insertLink(view: EditorView): boolean {
    const { state } = view;
    const sel = state.selection.main;
    const link = ancestor(state, sel.from, sel.to, 'Link');
    if (link) {
        // Already a link: unlink, keeping the text.
        const marks = link.getChildren('LinkMark');
        if (marks.length >= 2) {
            const label = state.sliceDoc(marks[0].to, marks[1].from);
            view.dispatch({
                changes: { from: link.from, to: link.to, insert: label },
                selection: EditorSelection.range(link.from, link.from + label.length),
                userEvent: 'input.format',
            });
            return true;
        }
    }
    const selected = state.sliceDoc(sel.from, sel.to);
    if (/^(https?:\/\/|mailto:)\S+$/.test(selected)) {
        const insert = `[](${selected})`;
        view.dispatch({
            changes: { from: sel.from, to: sel.to, insert },
            selection: EditorSelection.cursor(sel.from + 1),
            userEvent: 'input.format',
        });
        return true;
    }
    const label = selected || 'text';
    const insert = `[${label}](url)`;
    const urlFrom = sel.from + label.length + 3;
    view.dispatch({
        changes: { from: sel.from, to: sel.to, insert },
        selection: selected
            ? EditorSelection.range(urlFrom, urlFrom + 3)
            : EditorSelection.range(sel.from + 1, sel.from + 1 + label.length),
        userEvent: 'input.format',
    });
    return true;
}

/** Puts a block on lines of its own, with a blank line before and after it. */
export function insertBlock(view: EditorView, block: string, cursorOffset: number, selectLength = 0): boolean {
    const { state } = view;
    const doc = state.doc;
    const line = doc.lineAt(state.selection.main.to);
    const blank = (n: number) => n < 1 || n > doc.lines || doc.line(n).text.trim() === '';
    let from: number;
    let to: number;
    let before = '';
    let after = '';
    if (line.text.trim() === '') {
        // Use the empty line itself.
        from = line.from;
        to = line.to;
        if (!blank(line.number - 1)) before = '\n';
        if (line.number < doc.lines && !blank(line.number + 1)) after = '\n';
    } else {
        from = to = line.to;
        before = '\n\n';
        if (line.number < doc.lines && !blank(line.number + 1)) after = '\n';
    }
    const start = from + before.length + cursorOffset;
    view.dispatch({
        changes: { from, to, insert: before + block + after },
        selection: EditorSelection.range(start, start + selectLength),
        userEvent: 'input.format',
        scrollIntoView: true,
    });
    return true;
}

export function insertTable(view: EditorView): boolean {
    const table = '| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |';
    return insertBlock(view, table, 2, 'Column 1'.length);
}

/** Which toolbar formats apply where the cursor is, for lighting up buttons. */
export function activeFormats(state: EditorState): Set<string> {
    const out = new Set<string>();
    for (const f of Object.keys(MARKS) as InlineFormat[]) if (isInlineActive(state, f)) out.add(f);
    const lf = lineFormatOf(state.doc.lineAt(state.selection.main.head).text);
    if (lf) out.add(lf);
    const { from, to } = state.selection.main;
    if (ancestor(state, from, to, 'Link')) out.add('link');
    if (ancestor(state, from, to, 'FencedCode')) out.add('codeblock');
    return out;
}

/** Formatting applies to Markdown notes, not to .py / .sh files shown as code. */
export function canFormat(view: EditorView): boolean {
    return !view.dom.classList.contains('cm-codefile');
}

const guarded = (run: (view: EditorView) => boolean) => (view: EditorView) => (canFormat(view) ? run(view) : false);

export const formatKeymap = keymap.of([
    { key: 'Mod-b', run: guarded((v) => toggleInline(v, 'bold')), preventDefault: true },
    { key: 'Mod-i', run: guarded((v) => toggleInline(v, 'italic')), preventDefault: true },
    { key: 'Mod-u', run: guarded((v) => toggleInline(v, 'underline')), preventDefault: true },
    { key: 'Mod-k', run: guarded(insertLink), preventDefault: true },
]);

/**
 * Triple-click selects the line up to its end, as in other Mac apps.
 * CodeMirror's own triple-click also takes the line break, so the
 * highlight ran on into the start of the next line.
 */
export const lineSelectOnTripleClick = EditorView.mouseSelectionStyle.of((view, event) => {
    if (event.button !== 0 || event.detail !== 3 || event.shiftKey || event.altKey) return null;
    const at = (e: MouseEvent) => view.posAtCoords({ x: e.clientX, y: e.clientY }, false);
    let start = at(event);
    return {
        get(cur) {
            const pos = at(cur);
            const a = view.state.doc.lineAt(Math.min(start, pos));
            const b = view.state.doc.lineAt(Math.max(start, pos));
            return pos < start ? EditorSelection.single(b.to, a.from) : EditorSelection.single(a.from, b.to);
        },
        update(u) {
            if (u.docChanged) start = u.changes.mapPos(start);
        },
    };
});
