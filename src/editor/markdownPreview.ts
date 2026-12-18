/**
 * Markdown live preview, in the style of Obsidian.
 *
 * The file stays plain Markdown; only its look changes. Headings grow, bold
 * and italic text is styled with the ** and _ hidden, inline code becomes a
 * chip, links show their text, lists get bullets and checkboxes, and GitHub
 * tables are drawn as real tables. The line the cursor is on shows its raw
 * Markdown again so it can be edited, and a table turns back into text while
 * the cursor is inside it.
 *
 * Code blocks are handled separately, in codeBlocks.ts; this file skips them.
 */
import { EditorState, Extension, Prec, Range, StateEffect, StateField } from '@codemirror/state';
import { currentDiagramTheme, MermaidWidget, type DiagramTheme } from './mermaid';
import {
    Command,
    Decoration,
    DecorationSet,
    EditorView,
    ViewPlugin,
    ViewUpdate,
    WidgetType,
    keymap,
} from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { ImageWidget, isImagePath, noteContext, resolveTarget, splitAlt } from './images';

/* ------------------------------------------------------------------ */
/* Shared helpers                                                       */
/* ------------------------------------------------------------------ */

function touchesSelection(state: EditorState, from: number, to: number) {
    return state.selection.ranges.some((r) => r.from <= to && r.to >= from);
}

/** YAML front matter (--- ... --- at the very top), which Markdown would misread. */
function frontMatterEnd(state: EditorState): number {
    const doc = state.doc;
    if (doc.lines < 2 || doc.line(1).text.trimEnd() !== '---') return -1;
    const limit = Math.min(doc.lines, 300);
    for (let n = 2; n <= limit; n++) {
        const t = doc.line(n).text.trimEnd();
        if (t === '---' || t === '...') return doc.line(n).to;
    }
    return -1;
}

const SAFE_URL = /^(https?:|mailto:)/i;

async function openLink(url: string) {
    if (!SAFE_URL.test(url)) return;
    try {
        const { openUrl } = await import('@tauri-apps/plugin-opener');
        await openUrl(url);
    } catch {
        window.open(url, '_blank', 'noopener');
    }
}

/** Obsidian callout types, grouped by colour. */
const CALLOUT_KIND: Record<string, string> = {
    note: 'blue', info: 'blue', todo: 'blue',
    abstract: 'cyan', summary: 'cyan', tldr: 'cyan',
    tip: 'green', hint: 'green', important: 'green', success: 'green', check: 'green', done: 'green',
    question: 'yellow', help: 'yellow', faq: 'yellow',
    warning: 'orange', caution: 'orange', attention: 'orange',
    failure: 'red', fail: 'red', missing: 'red', danger: 'red', error: 'red', bug: 'red',
    example: 'purple',
    quote: 'grey', cite: 'grey',
};

const CALLOUT_LINE = /^(\s*>\s*)(\[!([A-Za-z-]+)\][+-]?\s*)(.*)$/;

/* ------------------------------------------------------------------ */
/* Widgets                                                              */
/* ------------------------------------------------------------------ */

class BulletWidget extends WidgetType {
    eq() {
        return true;
    }
    toDOM() {
        const el = document.createElement('span');
        el.className = 'cm-md-bullet';
        el.textContent = '•';
        return el;
    }
}

class CheckboxWidget extends WidgetType {
    constructor(readonly checked: boolean, readonly pos: number) {
        super();
    }
    eq(other: CheckboxWidget) {
        return other.checked === this.checked && other.pos === this.pos;
    }
    toDOM(view: EditorView) {
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.className = 'cm-md-task';
        box.checked = this.checked;
        box.addEventListener('mousedown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            // pos is the "[" of "[ ]"; the state character sits after it.
            view.dispatch({
                changes: { from: this.pos + 1, to: this.pos + 2, insert: this.checked ? ' ' : 'x' },
                userEvent: 'input',
            });
        });
        return box;
    }
    ignoreEvent() {
        return true;
    }
}

class CalloutLabel extends WidgetType {
    constructor(readonly label: string) {
        super();
    }
    eq(other: CalloutLabel) {
        return other.label === this.label;
    }
    toDOM() {
        const el = document.createElement('span');
        el.className = 'cm-md-callout-label';
        el.textContent = this.label;
        return el;
    }
}

/* ------------------------------------------------------------------ */
/* Inline and line styling                                              */
/* ------------------------------------------------------------------ */

const hide = Decoration.replace({});
const mark = (cls: string) => Decoration.mark({ class: cls });
const line = (cls: string) => Decoration.line({ class: cls });

const INLINE_STYLE: Record<string, string> = {
    Emphasis: 'cm-md-em',
    StrongEmphasis: 'cm-md-strong',
    Strikethrough: 'cm-md-strike',
    InlineCode: 'cm-md-code',
};

function buildInline(view: EditorView): DecorationSet {
    const { state } = view;
    const doc = state.doc;
    const decos: Range<Decoration>[] = [];
    const focused = view.hasFocus;
    const fmEnd = frontMatterEnd(state);
    const tree = syntaxTree(state);

    /** Raw Markdown shows on lines the cursor is on. */
    const activeCache = new Map<number, boolean>();
    const isActive = (pos: number) => {
        if (!focused) return false;
        const ln = doc.lineAt(pos);
        let v = activeCache.get(ln.number);
        if (v === undefined) {
            v = touchesSelection(state, ln.from, ln.to);
            activeCache.set(ln.number, v);
        }
        return v;
    };
    /** Hides a syntax mark, plus one following space if asked. */
    const hideMark = (from: number, to: number, withSpace = false) => {
        if (isActive(from)) return;
        if (withSpace && doc.sliceString(to, to + 1) === ' ') to++;
        if (to > from) decos.push(hide.range(from, to));
    };
    const lineDeco = (pos: number, cls: string) => decos.push(line(cls).range(doc.lineAt(pos).from));

    for (const { from, to } of view.visibleRanges) {
        if (fmEnd > 0 && from <= fmEnd) {
            for (let pos = 0; pos <= Math.min(fmEnd, to); ) {
                const ln = doc.lineAt(pos);
                decos.push(line('cm-md-frontmatter').range(ln.from));
                pos = ln.to + 1;
            }
        }

        tree.iterate({
            from,
            to,
            enter: (ref) => {
                const node = ref.node;
                if (fmEnd > 0 && node.to <= fmEnd + 1 && node.name !== 'Document') return false;
                const name = node.name;

                switch (name) {
                    case 'FencedCode':
                    case 'CodeBlock':
                    case 'HTMLBlock':
                    case 'CommentBlock':
                        return false;

                    case 'ATXHeading1':
                    case 'ATXHeading2':
                    case 'ATXHeading3':
                    case 'ATXHeading4':
                    case 'ATXHeading5':
                    case 'ATXHeading6': {
                        lineDeco(node.from, `cm-md-h cm-md-h${name.slice(-1)}`);
                        for (let c = node.firstChild; c; c = c.nextSibling) {
                            if (c.name !== 'HeaderMark') continue;
                            if (c.from === node.from) hideMark(c.from, c.to, true);
                            else hideMark(c.from - (doc.sliceString(c.from - 1, c.from) === ' ' ? 1 : 0), c.to);
                        }
                        return;
                    }

                    case 'SetextHeading1':
                    case 'SetextHeading2': {
                        const level = name.slice(-1);
                        const markNode = node.getChild('HeaderMark');
                        const first = doc.lineAt(node.from).number;
                        const last = doc.lineAt(markNode ? markNode.from : node.to).number;
                        for (let n = first; n < last; n++) {
                            decos.push(line(`cm-md-h cm-md-h${level}`).range(doc.line(n).from));
                        }
                        if (markNode && !isActive(markNode.from)) {
                            lineDeco(markNode.from, 'cm-md-setext-mark');
                            hideMark(markNode.from, markNode.to);
                        }
                        return;
                    }

                    case 'Emphasis':
                    case 'StrongEmphasis':
                    case 'Strikethrough':
                    case 'InlineCode':
                        decos.push(mark(INLINE_STYLE[name]).range(node.from, node.to));
                        for (let c = node.firstChild; c; c = c.nextSibling) {
                            if (c.name === 'EmphasisMark' || c.name === 'StrikethroughMark' || c.name === 'CodeMark') {
                                hideMark(c.from, c.to);
                            }
                        }
                        return;

                    case 'Escape':
                        hideMark(node.from, node.from + 1);
                        return false;

                    case 'Link': {
                        const url = node.getChild('URL');
                        const marks = node.getChildren('LinkMark');
                        if (!url || marks.length < 2) return false;
                        const href = doc.sliceString(url.from, url.to);
                        const labelFrom = marks[0].to;
                        const labelTo = marks[1].from;
                        if (labelTo <= labelFrom) return false;
                        decos.push(
                            Decoration.mark({
                                class: 'cm-md-link',
                                attributes: { 'data-href': href, title: `${href}\n⌘-click to open` },
                            }).range(labelFrom, labelTo)
                        );
                        hideMark(node.from, labelFrom);
                        hideMark(labelTo, node.to);
                        return;
                    }

                    case 'Image': {
                        const url = node.getChild('URL');
                        const marks = node.getChildren('LinkMark');
                        if (!url || marks.length < 2) return false;
                        const ctx = state.facet(noteContext);
                        const target = resolveTarget(doc.sliceString(url.from, url.to), ctx);
                        if (!target) return false;
                        const { alt, width } = splitAlt(doc.sliceString(marks[0].to, marks[1].from));
                        if (isActive(node.from)) {
                            decos.push(
                                Decoration.widget({ widget: new ImageWidget(target, false, alt, width, ctx, true), side: 1 }).range(node.to)
                            );
                        } else {
                            decos.push(
                                Decoration.replace({ widget: new ImageWidget(target, false, alt, width, ctx, false) }).range(node.from, node.to)
                            );
                        }
                        return false;
                    }

                    case 'Autolink':
                    case 'URL': {
                        if (name === 'URL' && node.parent && /^(Link|Image|Autolink|LinkReference)$/.test(node.parent.name)) {
                            return false;
                        }
                        const target = name === 'URL' ? node : node.getChild('URL');
                        if (!target) return false;
                        let href = doc.sliceString(target.from, target.to);
                        if (/^www\./i.test(href)) href = 'https://' + href;
                        decos.push(
                            Decoration.mark({
                                class: 'cm-md-link',
                                attributes: { 'data-href': href, title: `${href}\n⌘-click to open` },
                            }).range(target.from, target.to)
                        );
                        if (name === 'Autolink') {
                            hideMark(node.from, target.from);
                            hideMark(target.to, node.to);
                        }
                        return false;
                    }

                    case 'Blockquote': {
                        if (node.parent && node.parent.name === 'Blockquote') return;
                        const firstLine = doc.lineAt(node.from);
                        const lastLine = doc.lineAt(node.to);
                        const callout = CALLOUT_LINE.exec(firstLine.text);
                        let cls = 'cm-md-quote';
                        if (callout) {
                            const type = callout[3].toLowerCase();
                            cls = `cm-md-callout cm-md-callout-${CALLOUT_KIND[type] ?? 'blue'}`;
                            if (!isActive(firstLine.from)) {
                                const tagFrom = firstLine.from + callout[1].length;
                                const tagTo = tagFrom + callout[2].length;
                                const title = callout[4].trim();
                                if (title) {
                                    decos.push(hide.range(tagFrom, tagTo));
                                } else {
                                    const label = type.charAt(0).toUpperCase() + type.slice(1);
                                    decos.push(
                                        Decoration.replace({ widget: new CalloutLabel(label) }).range(tagFrom, tagTo)
                                    );
                                }
                            }
                        }
                        for (let n = firstLine.number; n <= lastLine.number; n++) {
                            let c = cls;
                            if (n === firstLine.number) c += ' cm-md-quote-first' + (callout ? ' cm-md-callout-title' : '');
                            if (n === lastLine.number) c += ' cm-md-quote-last';
                            decos.push(line(c).range(doc.line(n).from));
                        }
                        return;
                    }

                    case 'QuoteMark':
                        hideMark(node.from, node.to, true);
                        return false;

                    case 'ListItem': {
                        const listMark = node.getChild('ListMark');
                        const task = node.getChild('Task');
                        const taskMarker = task?.getChild('TaskMarker');
                        if (listMark && taskMarker) {
                            const checked = /x/i.test(doc.sliceString(taskMarker.from, taskMarker.to));
                            if (!isActive(listMark.from)) {
                                hideMark(listMark.from, listMark.to, true);
                                decos.push(
                                    Decoration.replace({ widget: new CheckboxWidget(checked, taskMarker.from) })
                                        .range(taskMarker.from, taskMarker.to)
                                );
                            }
                            if (checked && task) {
                                const start = taskMarker.to + (doc.sliceString(taskMarker.to, taskMarker.to + 1) === ' ' ? 1 : 0);
                                if (task.to > start) decos.push(mark('cm-md-done').range(start, task.to));
                            }
                        } else if (listMark) {
                            const ordered = node.parent?.name === 'OrderedList';
                            if (ordered) {
                                decos.push(mark('cm-md-listmark').range(listMark.from, listMark.to));
                            } else if (!isActive(listMark.from)) {
                                decos.push(
                                    Decoration.replace({ widget: new BulletWidget() }).range(listMark.from, listMark.to)
                                );
                            }
                        }
                        return;
                    }

                    case 'HorizontalRule':
                        if (!isActive(node.from)) {
                            lineDeco(node.from, 'cm-md-hr');
                            hideMark(node.from, node.to);
                        }
                        return false;

                    case 'Table': {
                        // Drawn by the table field; while the cursor is inside,
                        // the raw rows are shown in a monospaced font so the
                        // pipes line up.
                        const first = doc.lineAt(node.from).number;
                        const last = doc.lineAt(node.to).number;
                        for (let n = first; n <= last; n++) {
                            decos.push(line('cm-md-table-raw').range(doc.line(n).from));
                        }
                        return;
                    }
                }
                return;
            },
        });
    }

    const inCode = (pos: number) => {
        for (let n: SyntaxNode | null = tree.resolveInner(pos, 1); n; n = n.parent) {
            if (/^(InlineCode|FencedCode|CodeBlock|CodeText|CodeMark|HTMLBlock|CommentBlock)$/.test(n.name)) return true;
        }
        return fmEnd > 0 && pos < fmEnd;
    };
    const ctx = state.facet(noteContext);

    for (const { from, to } of view.visibleRanges) {
        const text = doc.sliceString(from, to);
        let m: RegExpExecArray | null;

        // [[Wiki links]] from Obsidian: styled, not followed. ![[pic.png]] shows the picture.
        const wiki = /(!?)\[\[([^\]\n]+)\]\]/g;
        while ((m = wiki.exec(text))) {
            const start = from + m.index;
            const end = start + m[0].length;
            if (inCode(start)) continue;
            const [name, size] = m[2].split('|');
            if (m[1] && isImagePath(name.trim())) {
                const { width } = splitAlt(size ? `|${size}` : '');
                const widget = (below: boolean) => new ImageWidget(name.trim(), true, name.trim(), width, ctx, below);
                if (isActive(start)) decos.push(Decoration.widget({ widget: widget(true), side: 1 }).range(end));
                else decos.push(Decoration.replace({ widget: widget(false) }).range(start, end));
                continue;
            }
            decos.push(mark('cm-md-wikilink').range(start + m[1].length, end));
        }

        // ==highlight== (Obsidian) and <u>underline</u>: not in GFM, so found by pattern.
        const extra = /==(?=[^=\s])([^=\n]|=(?!=))*?[^=\s]==|==[^=\s]==|<u>[^\n]*?<\/u>/g;
        while ((m = extra.exec(text))) {
            const start = from + m.index;
            const end = start + m[0].length;
            if (inCode(start)) continue;
            const underline = m[0].startsWith('<u>');
            const open = underline ? 3 : 2;
            const close = underline ? 4 : 2;
            decos.push(mark(underline ? 'cm-md-underline' : 'cm-md-highlight').range(start, end));
            hideMark(start, start + open);
            hideMark(end - close, end);
        }
    }

    return Decoration.set(decos, true);
}

const inlinePreview = ViewPlugin.fromClass(
    class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
            this.decorations = buildInline(view);
        }
        update(u: ViewUpdate) {
            if (
                u.docChanged ||
                u.selectionSet ||
                u.viewportChanged ||
                u.focusChanged ||
                syntaxTree(u.startState) !== syntaxTree(u.state)
            ) {
                this.decorations = buildInline(u.view);
            }
        }
    },
    {
        decorations: (v) => v.decorations,
        eventHandlers: {
            mousedown(e, view) {
                if (!(e.metaKey || e.ctrlKey) || e.button !== 0) return false;
                const el = (e.target as HTMLElement).closest<HTMLElement>('[data-href]');
                if (!el || !view.contentDOM.contains(el)) return false;
                e.preventDefault();
                void openLink(el.dataset.href!);
                return true;
            },
        },
    }
);

/* ------------------------------------------------------------------ */
/* Tables                                                               */
/* ------------------------------------------------------------------ */

type Align = 'left' | 'center' | 'right' | '';

/** Builds DOM for a run of inline Markdown, from the syntax tree. */
function renderInline(state: EditorState, node: SyntaxNode, from: number, to: number, out: HTMLElement) {
    const doc = state.doc;
    let pos = from;
    const text = (a: number, b: number) => {
        if (b > a) out.appendChild(document.createTextNode(doc.sliceString(a, b)));
    };
    for (let c = node.firstChild; c; c = c.nextSibling) {
        if (c.to <= from || c.from >= to) continue;
        text(pos, c.from);
        pos = c.to;
        switch (c.name) {
            case 'EmphasisMark':
            case 'StrikethroughMark':
            case 'CodeMark':
            case 'LinkMark':
                break;
            case 'Escape':
                text(c.from + 1, c.to);
                break;
            case 'Emphasis':
            case 'StrongEmphasis':
            case 'Strikethrough':
            case 'InlineCode': {
                const tag = { Emphasis: 'em', StrongEmphasis: 'strong', Strikethrough: 's', InlineCode: 'code' }[c.name]!;
                const el = document.createElement(tag);
                el.className = INLINE_STYLE[c.name];
                renderInline(state, c, c.from, c.to, el);
                out.appendChild(el);
                break;
            }
            case 'Link': {
                const url = c.getChild('URL');
                const marks = c.getChildren('LinkMark');
                if (!url || marks.length < 2) {
                    text(c.from, c.to);
                    break;
                }
                const el = document.createElement('span');
                el.className = 'cm-md-link';
                el.dataset.href = doc.sliceString(url.from, url.to);
                el.title = `${el.dataset.href}\n⌘-click to open`;
                renderInline(state, c, marks[0].to, marks[1].from, el);
                out.appendChild(el);
                break;
            }
            case 'URL':
            case 'Autolink': {
                const u = c.name === 'URL' ? c : c.getChild('URL');
                const href = u ? doc.sliceString(u.from, u.to) : doc.sliceString(c.from, c.to);
                const el = document.createElement('span');
                el.className = 'cm-md-link';
                el.dataset.href = /^www\./i.test(href) ? 'https://' + href : href;
                el.textContent = href;
                out.appendChild(el);
                break;
            }
            default:
                text(c.from, c.to);
        }
    }
    text(pos, to);
}

/** Splits a table row into cell ranges at its unescaped pipes. */
function cellRanges(state: EditorState, row: SyntaxNode): [number, number][] {
    const ln = state.doc.lineAt(row.from);
    const pipes = row.getChildren('TableDelimiter').map((d) => d.from);
    const bounds = [ln.from, ...pipes.flatMap((p) => [p, p + 1]), ln.to];
    const cells: [number, number][] = [];
    for (let i = 0; i < bounds.length; i += 2) cells.push([bounds[i], bounds[i + 1]]);
    const blank = ([a, b]: [number, number]) => state.doc.sliceString(a, b).trim() === '';
    if (pipes.length && blank(cells[0]) && pipes[0] === ln.from + /^\s*/.exec(ln.text)![0].length) cells.shift();
    if (pipes.length && cells.length && blank(cells[cells.length - 1])) cells.pop();
    return cells;
}

function alignments(text: string): Align[] {
    return text
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((s) => {
            const t = s.trim();
            const l = t.startsWith(':');
            const r = t.endsWith(':');
            return l && r ? 'center' : r ? 'right' : l ? 'left' : '';
        });
}

class TableWidget extends WidgetType {
    constructor(readonly source: string, readonly from: number, readonly build: () => HTMLElement) {
        super();
    }

    eq(other: TableWidget) {
        return other.source === this.source && other.from === this.from;
    }

    toDOM(view: EditorView) {
        const wrap = document.createElement('div');
        wrap.className = 'cm-md-table-wrap';
        wrap.appendChild(this.build());
        wrap.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            const link = (e.target as HTMLElement).closest<HTMLElement>('[data-href]');
            if (link && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void openLink(link.dataset.href!);
                return;
            }
            // Clicking a row drops the cursor at the start of that row's
            // source line, which turns the table back into text.
            e.preventDefault();
            const tr = (e.target as HTMLElement).closest('tr');
            const rows = Array.from(wrap.querySelectorAll('tr'));
            const idx = tr ? rows.indexOf(tr) : 0;
            const doc = view.state.doc;
            const firstLine = doc.lineAt(this.from).number;
            const lineNo = Math.min(doc.lines, firstLine + (idx <= 0 ? 0 : idx + 1));
            const ln = doc.line(lineNo);
            const cell = (e.target as HTMLElement).closest('td, th');
            let pos = ln.from;
            if (cell) {
                // Land inside the clicked cell, after its leading pipe.
                const cellIdx = Array.from(cell.parentElement!.children).indexOf(cell);
                let seen = -1;
                for (let i = 0; i < ln.text.length; i++) {
                    if (ln.text[i] === '|' && ln.text[i - 1] !== '\\') {
                        seen++;
                        if (seen === cellIdx) {
                            pos = ln.from + i + 1 + (ln.text[i + 1] === ' ' ? 1 : 0);
                            break;
                        }
                    }
                }
            }
            view.focus();
            view.dispatch({ selection: { anchor: pos } });
        });
        return wrap;
    }

    ignoreEvent() {
        return true;
    }
}

function tableWidget(state: EditorState, table: SyntaxNode): TableWidget {
    const doc = state.doc;
    const from = doc.lineAt(table.from).from;
    const to = doc.lineAt(table.to).to;
    const source = doc.sliceString(from, to);
    const build = () => {
        const header = table.getChild('TableHeader');
        const delim = table.getChildren('TableDelimiter').find((d) => doc.lineAt(d.from).number !== doc.lineAt(table.from).number);
        const aligns = delim ? alignments(doc.sliceString(delim.from, delim.to)) : [];
        const el = document.createElement('table');
        el.className = 'cm-md-table';
        const columns = header ? cellRanges(state, header).length : 0;

        const addRow = (row: SyntaxNode, parent: HTMLElement, tag: 'th' | 'td') => {
            const tr = document.createElement('tr');
            const ranges = cellRanges(state, row);
            const cells = row.getChildren('TableCell');
            for (let i = 0; i < Math.max(columns, 1); i++) {
                const td = document.createElement(tag);
                if (aligns[i]) td.style.textAlign = aligns[i];
                const range = ranges[i];
                if (range) {
                    const cell = cells.find((c) => c.from >= range[0] && c.to <= range[1]);
                    if (cell) renderInline(state, cell, cell.from, cell.to, td);
                }
                tr.appendChild(td);
            }
            parent.appendChild(tr);
        };

        const thead = document.createElement('thead');
        if (header) addRow(header, thead, 'th');
        el.appendChild(thead);
        const tbody = document.createElement('tbody');
        for (const row of table.getChildren('TableRow')) addRow(row, tbody, 'td');
        el.appendChild(tbody);
        return el;
    };
    return new TableWidget(source, from, build);
}

interface TableInfo {
    decorations: DecorationSet;
    /** Ranges currently drawn as tables (whole lines). */
    ranges: { from: number; to: number }[];
}

/** A closed ```mermaid block the cursor is not in, drawn as its diagram. */
function mermaidBlock(state: EditorState, node: SyntaxNode, theme: DiagramTheme) {
    const info = node.getChild('CodeInfo');
    if (!info || state.doc.sliceString(info.from, info.to).trim().toLowerCase() !== 'mermaid') return null;
    const marks = node.getChildren('CodeMark');
    const doc = state.doc;
    const open = doc.lineAt(node.from);
    const close = marks.length > 1 ? doc.lineAt(marks[marks.length - 1].from) : null;
    if (!close || close.number <= open.number + 1) return null;
    const from = open.from;
    const to = close.to;
    if (touchesSelection(state, from, to)) return null;
    const codeFrom = doc.line(open.number + 1).from;
    const source = doc.sliceString(codeFrom, doc.line(close.number - 1).to);
    if (!source.trim()) return null;
    return { from, to, widget: new MermaidWidget(source, from, codeFrom, theme) };
}

function buildTables(state: EditorState): TableInfo {
    const theme = currentDiagramTheme();
    const decos: Range<Decoration>[] = [];
    const ranges: { from: number; to: number }[] = [];
    const fmEnd = frontMatterEnd(state);
    syntaxTree(state).iterate({
        enter: (ref) => {
            if (ref.name === 'FencedCode') {
                const diagram = mermaidBlock(state, ref.node, theme);
                if (diagram) {
                    decos.push(Decoration.replace({ widget: diagram.widget, block: true }).range(diagram.from, diagram.to));
                    ranges.push({ from: diagram.from, to: diagram.to });
                }
                return false;
            }
            if (ref.name === 'CodeBlock') return false;
            if (ref.name !== 'Table') return;
            const from = state.doc.lineAt(ref.from).from;
            const to = state.doc.lineAt(ref.to).to;
            if (fmEnd > 0 && from <= fmEnd) return false;
            if (touchesSelection(state, from, to)) return false;
            decos.push(Decoration.replace({ widget: tableWidget(state, ref.node), block: true }).range(from, to));
            ranges.push({ from, to });
            return false;
        },
    });
    return { decorations: Decoration.set(decos), ranges };
}

/** Diagrams are drawn for the app's theme: redraw when it changes. */
const redrawDiagrams = StateEffect.define<null>();
const followTheme = ViewPlugin.define((view) => {
    const observer = new MutationObserver(() => view.dispatch({ effects: redrawDiagrams.of(null) }));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return { destroy: () => observer.disconnect() };
});

const tableField = StateField.define<TableInfo>({
    create: buildTables,
    update(value, tr) {
        if (
            tr.docChanged ||
            tr.selection ||
            tr.effects.some((e) => e.is(redrawDiagrams)) ||
            syntaxTree(tr.startState) !== syntaxTree(tr.state)
        ) {
            return buildTables(tr.state);
        }
        return value;
    },
    provide: (f) => EditorView.decorations.from(f, (v) => v.decorations),
});

/**
 * Arrow keys step into a drawn table rather than over it: without this the
 * cursor would jump past the widget and the table could only be edited with
 * the mouse.
 */
function enterTable(forward: boolean): Command {
    return (view) => {
        const { state } = view;
        const sel = state.selection.main;
        if (!sel.empty || state.selection.ranges.length > 1) return false;
        const ln = state.doc.lineAt(sel.head);
        // Still moving within a wrapped line: nothing to do.
        if (state.doc.lineAt(view.moveVertically(sel, forward).head).number === ln.number) return false;
        const { ranges } = state.field(tableField);
        const target = ranges.find((r) => (forward ? r.from === ln.to + 1 : r.to === ln.from - 1));
        if (!target) return false;
        const pos = forward ? target.from : state.doc.lineAt(target.to).from;
        view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
        return true;
    };
}

/* ------------------------------------------------------------------ */
/* The extension                                                        */
/* ------------------------------------------------------------------ */

/** Live preview for a prose document. Add it alongside the prose language. */
export const markdownPreview: Extension = [
    tableField,
    followTheme,
    inlinePreview,
    Prec.high(
        keymap.of([
            { key: 'ArrowDown', run: enterTable(true) },
            { key: 'ArrowUp', run: enterTable(false) },
        ])
    ),
    EditorView.editorAttributes.of({ class: 'cm-md-preview' }),
];
