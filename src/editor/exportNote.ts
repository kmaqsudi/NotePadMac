import { invoke } from '@tauri-apps/api/core';
import { message, save } from '@tauri-apps/plugin-dialog';
import { Marked, type Tokens } from 'marked';
import { useEditorStore, type Tab } from '../stores/editorStore';
import { usePrintStore } from '../hooks/usePrint';
import { docModeFor } from './codeBlocks';
import { dirOf, imageDataUrl, splitAlt, type NoteContext } from './images';
import { renderMermaid } from './mermaid';

/*
 * File → Export as HTML… / PDF…: the note as a finished page, the way the
 * editor's Markdown rendering shows it. Images are carried inside the file,
 * so it can be sent on its own. Scripts (.sh, .py) export as code.
 */

const escapeHtml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const widthAttr = (w: number | null) => (w ? ` width="${w}"` : '');

const md = new Marked({
    gfm: true,
    // A line break in the note is a line break on the page, as in the editor.
    breaks: true,
    extensions: [
        {
            // ==highlight==
            name: 'highlight',
            level: 'inline',
            start: (src: string) => src.indexOf('=='),
            tokenizer(src: string) {
                const m = /^==(?=\S)([^=\n]*?\S)==/.exec(src);
                if (m) return { type: 'highlight', raw: m[0], tokens: this.lexer.inlineTokens(m[1]) };
            },
            renderer(token) {
                return `<mark>${this.parser.parseInline(token.tokens ?? [])}</mark>`;
            },
        },
        {
            // ![[picture.png]] and ![[picture.png|300]]
            name: 'embed',
            level: 'inline',
            start: (src: string) => src.indexOf('![['),
            tokenizer(src: string) {
                const m = /^!\[\[([^\]\n|]+)(?:\|(\d+))?\]\]/.exec(src);
                if (m) return { type: 'embed', raw: m[0], name: m[1].trim(), width: m[2] ? Number(m[2]) : null };
            },
            renderer(token) {
                return `<img alt="${escapeHtml(token.name)}" data-embed="${escapeHtml(token.name)}"${widthAttr(token.width)}>`;
            },
        },
    ],
    renderer: {
        // ```mermaid: drawn below, once parsed.
        code({ text, lang }: Tokens.Code) {
            if ((lang ?? '').trim().toLowerCase() !== 'mermaid') return false;
            return `<div class="mermaid-diagram" data-mermaid="${escapeHtml(text)}"></div>\n`;
        },
        // ![alt|300](pic.png): the width the resize handle wrote.
        image({ href, title, text }: Tokens.Image) {
            const { alt, width } = splitAlt(text);
            const t = title ? ` title="${escapeHtml(title)}"` : '';
            return `<img alt="${escapeHtml(alt)}" data-src="${escapeHtml(href)}"${t}${widthAttr(width)}>`;
        },
    },
});

/** The page's own look: plain and light, for reading and printing. */
export const EXPORT_CSS = `
.export-doc { max-width: 760px; margin: 0 auto; padding: 32px 24px; color: #1f2328; background: #fff;
  font: 15px/1.6 -apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, sans-serif; }
.export-doc h1, .export-doc h2, .export-doc h3, .export-doc h4 { line-height: 1.25; margin: 1.4em 0 0.5em; }
.export-doc h1 { font-size: 1.9em; padding-bottom: 0.25em; border-bottom: 1px solid #d0d7de; }
.export-doc h2 { font-size: 1.45em; padding-bottom: 0.2em; border-bottom: 1px solid #d0d7de; }
.export-doc h3 { font-size: 1.2em; }
.export-doc > :first-child { margin-top: 0; }
.export-doc p, .export-doc ul, .export-doc ol, .export-doc blockquote, .export-doc pre, .export-doc table { margin: 0 0 1em; }
.export-doc a { color: #0969da; }
.export-doc code { font: 0.88em/1.5 ui-monospace, Menlo, Monaco, monospace; background: #f3f4f6; padding: 0.15em 0.35em; border-radius: 4px; }
.export-doc pre { background: #f6f8fa; border: 1px solid #e5e7eb; border-radius: 6px; padding: 12px 14px;
  white-space: pre-wrap; overflow-wrap: anywhere; }
.export-doc pre code { background: none; padding: 0; font-size: 0.85em; }
.export-doc blockquote { margin-left: 0; padding: 0 1em; color: #57606a; border-left: 4px solid #d0d7de; }
.export-doc mark { background: #fff3a3; padding: 0 0.1em; }
.export-doc img { max-width: 100%; height: auto; }
.export-doc .mermaid-diagram { text-align: center; margin: 0 0 1em; break-inside: avoid; }
.export-doc .mermaid-diagram svg { max-width: 100%; height: auto; }
.export-doc table { border-collapse: collapse; }
.export-doc th, .export-doc td { border: 1px solid #d0d7de; padding: 6px 12px; }
.export-doc th { background: #f6f8fa; }
.export-doc ul:has(> li > input[type=checkbox]) { list-style: none; padding-left: 1.2em; }
.export-doc li > input[type=checkbox] { margin: 0 0.45em 0 -1.3em; vertical-align: -1px; }
.export-doc hr { border: 0; border-top: 1px solid #d0d7de; margin: 1.6em 0; }
.export-doc pre, .export-doc blockquote, .export-doc img, .export-doc tr { break-inside: avoid; }
.export-doc h1, .export-doc h2, .export-doc h3 { break-after: avoid; }
@media print { .export-doc { max-width: none; padding: 0; font-size: 11pt; } }
`;

/** The note's body as HTML, images included. */
export async function noteBodyHtml(tab: Tab): Promise<string> {
    if (docModeFor(tab.filePath, tab.content) !== 'prose') {
        return `<pre><code>${escapeHtml(tab.content)}</code></pre>`;
    }
    const html = await md.parse(tab.content);
    const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
    const ctx: NoteContext = { dir: dirOf(tab.filePath), tabId: tab.id };
    await Promise.all(
        [...doc.querySelectorAll<HTMLImageElement>('img[data-src], img[data-embed]')].map(async (img) => {
            const embed = img.dataset.embed;
            const target = embed ?? img.dataset.src ?? '';
            const src = await imageDataUrl(target, ctx, embed !== undefined);
            img.removeAttribute('data-src');
            img.removeAttribute('data-embed');
            img.setAttribute('src', src ?? target);
        }),
    );
    for (const el of doc.querySelectorAll<HTMLElement>('[data-mermaid]')) {
        const source = el.dataset.mermaid ?? '';
        el.removeAttribute('data-mermaid');
        try {
            el.innerHTML = await renderMermaid(source, 'export');
        } catch {
            // A diagram with a mistake goes out as its text.
            el.outerHTML = `<pre><code>${escapeHtml(source)}</code></pre>`;
        }
    }
    return doc.body.innerHTML;
}

const baseName = (tab: Tab) => (tab.title === 'Untitled' ? 'Untitled' : tab.title.replace(/\.[^./]+$/, '') || tab.title);

export function standaloneHtml(title: string, body: string): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
html { background: #fff; }
body { margin: 0; }
${EXPORT_CSS}
</style>
</head>
<body>
<article class="export-doc">
${body}
</article>
</body>
</html>
`;
}

export async function exportHtml(): Promise<boolean> {
    const tab = useEditorStore.getState().getActiveTab();
    if (!tab) return false;
    try {
        const path = await save({
            defaultPath: `${baseName(tab)}.html`,
            filters: [{ name: 'Web Page', extensions: ['html'] }],
        });
        if (!path) return false;
        const page = standaloneHtml(baseName(tab), await noteBodyHtml(tab));
        await invoke('write_file', { path, content: page, encoding: 'UTF-8', lineEnding: 'LF' });
        return true;
    } catch (err) {
        console.error('Export as HTML failed:', err);
        await message(`The page couldn't be saved: ${err}`, { title: 'Export as HTML', kind: 'error' }).catch(() => {});
        return false;
    }
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

export async function exportPdf(): Promise<boolean> {
    const tab = useEditorStore.getState().getActiveTab();
    if (!tab) return false;
    try {
        const path = await save({
            defaultPath: `${baseName(tab)}.pdf`,
            filters: [{ name: 'PDF', extensions: ['pdf'] }],
        });
        if (!path) return false;
        // The PDF is the page as printed: put the rendered note where the
        // print stylesheet shows it, and wait for it (and its images) to draw.
        usePrintStore.getState().setExport(await noteBodyHtml(tab));
        await nextFrame();
        await Promise.all(
            [...document.querySelectorAll<HTMLImageElement>('.print-document img')].map((img) =>
                img.decode().catch(() => {}),
            ),
        );
        await nextFrame();
        await invoke('export_pdf', { path });
        return true;
    } catch (err) {
        console.error('Export as PDF failed:', err);
        await message(`The PDF couldn't be saved: ${err}`, { title: 'Export as PDF', kind: 'error' }).catch(() => {});
        return false;
    }
}
