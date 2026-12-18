/**
 * Images in notes.
 *
 * Pasting a screenshot, dropping an image file or picking one from the
 * toolbar saves the image beside the note (in `attachments/`) and inserts a
 * plain Markdown link to it, so the file still opens anywhere. The live
 * preview then shows the picture in place of the link, and Obsidian's
 * `![[image.png]]` embeds too.
 *
 * Untitled tabs have no folder yet: their images wait in the app's data
 * folder and are moved next to the note when it is first saved
 * (`relocateImages`).
 */
import { EditorSelection, Facet } from '@codemirror/state';
import { EditorView, WidgetType } from '@codemirror/view';
import { invoke } from '@tauri-apps/api/core';

export interface NoteContext {
    /** Folder of the note's file, or null for an untitled tab. */
    dir: string | null;
    tabId: string;
}

export const noteContext = Facet.define<NoteContext, NoteContext>({
    combine: (values) => values[values.length - 1] ?? { dir: null, tabId: '' },
});

export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif', 'heic', 'tif', 'tiff'];

export function isImagePath(path: string): boolean {
    const ext = path.split('.').pop()?.toLowerCase() ?? '';
    return IMAGE_EXTENSIONS.includes(ext);
}

/** Folder of a file path. */
export function dirOf(path: string | null): string | null {
    if (!path) return null;
    const i = path.lastIndexOf('/');
    return i > 0 ? path.slice(0, i) : i === 0 ? '/' : null;
}

/** The explorer's folder, searched for `![[name.png]]` embeds. */
let searchRoot: string | null = null;
export function setImageSearchRoot(root: string | null) {
    searchRoot = root;
}

/* ------------------------------------------------------------------ */
/* Loading                                                              */
/* ------------------------------------------------------------------ */

const MIME: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    bmp: 'image/bmp',
    svg: 'image/svg+xml',
    avif: 'image/avif',
    heic: 'image/heic',
    tif: 'image/tiff',
    tiff: 'image/tiff',
};

/** Blob URLs of files already read, so redraws don't read them again. */
const loaded = new Map<string, Promise<string>>();

function loadFile(path: string): Promise<string> {
    let p = loaded.get(path);
    if (!p) {
        p = invoke<ArrayBuffer>('read_image', { path }).then((bytes) => {
            const ext = path.split('.').pop()?.toLowerCase() ?? 'png';
            return URL.createObjectURL(new Blob([bytes], { type: MIME[ext] ?? 'application/octet-stream' }));
        });
        // A missing file may appear later (still being saved): don't cache failures.
        p.catch(() => loaded.delete(path));
        loaded.set(path, p);
    }
    return p;
}

/** Forget a file's cached image, after it has moved. */
function forget(path: string) {
    const p = loaded.get(path);
    loaded.delete(path);
    p?.then((url) => URL.revokeObjectURL(url)).catch(() => {});
}

/** A link target as written, without <> and with %20 etc. decoded. */
export function cleanTarget(raw: string): string {
    let t = raw.trim();
    if (t.startsWith('<') && t.endsWith('>')) t = t.slice(1, -1);
    // A title after the URL: ![a](pic.png "title")
    else t = t.replace(/\s+("[^"]*"|'[^']*')$/, '');
    try {
        return decodeURI(t);
    } catch {
        return t;
    }
}

/** Absolute path (or web URL) for a link target, or null if it can't be known. */
export function resolveTarget(raw: string, ctx: NoteContext): string | null {
    const t = cleanTarget(raw);
    if (/^(https?:|data:image\/)/i.test(t)) return t;
    if (t.startsWith('file://')) return t.slice(7);
    if (t.startsWith('/')) return t;
    if (t.startsWith('~')) return null;
    if (!ctx.dir) return null;
    const parts = ctx.dir.split('/');
    for (const seg of t.split('/')) {
        if (seg === '..') parts.pop();
        else if (seg !== '.' && seg !== '') parts.push(seg);
    }
    return parts.join('/') || '/';
}

async function srcFor(target: string): Promise<string> {
    if (/^(https?:|data:)/i.test(target)) return target;
    return loadFile(target);
}

/** Where `![[name.png]]` points: next to the note, in its attachments folder, then anywhere in the explorer's folder. */
async function findEmbed(name: string, ctx: NoteContext, exists: (path: string) => Promise<unknown>): Promise<string> {
    const candidates: string[] = [];
    if (name.startsWith('/')) candidates.push(name);
    if (ctx.dir) candidates.push(`${ctx.dir}/${name}`, `${ctx.dir}/attachments/${name}`);
    for (const c of candidates) {
        try {
            await exists(c);
            return c;
        } catch {
            /* try the next */
        }
    }
    if (searchRoot) {
        const base = name.split('/').pop() ?? name;
        const found = await invoke<string | null>('find_file', { root: searchRoot, name: base });
        if (found) return found;
    }
    throw new Error('not found');
}

async function srcForEmbed(name: string, ctx: NoteContext): Promise<string> {
    return loadFile(await findEmbed(name, ctx, loadFile));
}

/**
 * An image as a data: URL, for a file that has to stand on its own (an
 * exported page). `embed` is a `![[name]]` embed rather than a link target.
 * Null if it can't be found; web images stay links.
 */
export async function imageDataUrl(target: string, ctx: NoteContext, embed = false): Promise<string | null> {
    try {
        const path = embed ? await findEmbed(target, ctx, loadFile) : resolveTarget(target, ctx);
        if (!path) return null;
        if (/^(https?:|data:)/i.test(path)) return path;
        const bytes = new Uint8Array(await invoke<ArrayBuffer>('read_image', { path }));
        const ext = path.split('.').pop()?.toLowerCase() ?? 'png';
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) {
            bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        return `data:${MIME[ext] ?? 'application/octet-stream'};base64,${btoa(bin)}`;
    } catch {
        return null;
    }
}

/* ------------------------------------------------------------------ */
/* The widget                                                           */
/* ------------------------------------------------------------------ */

export class ImageWidget extends WidgetType {
    constructor(
        /** Resolved path or URL, or the bare name for an embed. */
        readonly target: string,
        readonly embed: boolean,
        readonly alt: string,
        readonly width: number | null,
        readonly ctx: NoteContext,
        /** Shown under the raw link while it is being edited. */
        readonly below: boolean
    ) {
        super();
    }

    eq(other: ImageWidget) {
        return (
            other.target === this.target &&
            other.embed === this.embed &&
            other.alt === this.alt &&
            other.width === this.width &&
            other.below === this.below &&
            other.ctx.dir === this.ctx.dir
        );
    }

    toDOM(view: EditorView) {
        const wrap = document.createElement('span');
        wrap.className = 'cm-md-image' + (this.below ? ' cm-md-image-below' : '');
        const img = document.createElement('img');
        img.alt = this.alt;
        img.draggable = false;
        if (this.width) img.style.width = `${this.width}px`;
        img.addEventListener('load', () => view.requestMeasure());
        wrap.appendChild(img);
        wrap.appendChild(this.resizeHandle(view, wrap, img));
        const shown = this.embed ? srcForEmbed(this.target, this.ctx) : srcFor(this.target);
        shown.then(
            (src) => {
                img.src = src;
            },
            () => {
                wrap.classList.add('cm-md-image-missing');
                img.remove();
                const name = this.target.split('/').pop() || this.target;
                wrap.textContent = `Image not found: ${name}`;
                view.requestMeasure();
            }
        );
        return wrap;
    }

    /**
     * Corner handle: drag to resize. The new width is written into the link
     * (`![|300](...)` or `![[pic.png|300]]`), so it is kept in the file.
     */
    private resizeHandle(view: EditorView, wrap: HTMLElement, img: HTMLImageElement) {
        const handle = document.createElement('span');
        handle.className = 'cm-md-image-handle';
        handle.title = 'Drag to resize';
        const label = document.createElement('span');
        label.className = 'cm-md-image-size';
        handle.addEventListener('pointerdown', (down) => {
            if (down.button !== 0) return;
            down.preventDefault();
            down.stopPropagation();
            handle.setPointerCapture(down.pointerId);
            const startX = down.clientX;
            const startW = img.getBoundingClientRect().width;
            const limit = wrap.parentElement ? wrap.parentElement.getBoundingClientRect().width : Infinity;
            let width = Math.round(startW);
            wrap.classList.add('is-resizing');
            wrap.appendChild(label);
            const move = (e: PointerEvent) => {
                width = Math.round(Math.max(40, Math.min(limit, startW + e.clientX - startX)));
                img.style.width = `${width}px`;
                label.textContent = `${width} px`;
            };
            const end = (e: PointerEvent) => {
                handle.removeEventListener('pointermove', move);
                handle.removeEventListener('pointerup', end);
                handle.removeEventListener('pointercancel', end);
                wrap.classList.remove('is-resizing');
                label.remove();
                if (e.type === 'pointerup' && Math.abs(width - Math.round(startW)) >= 2) {
                    setImageWidth(view, view.posAtDOM(wrap), width);
                } else {
                    img.style.width = this.width ? `${this.width}px` : '';
                }
            };
            handle.addEventListener('pointermove', move);
            handle.addEventListener('pointerup', end);
            handle.addEventListener('pointercancel', end);
        });
        return handle;
    }

    get estimatedHeight() {
        return 120;
    }

    /** The editor leaves the resize handle to the widget. */
    ignoreEvent(event: Event) {
        return !!(event.target as Element | null)?.closest?.('.cm-md-image-handle');
    }
}

/** Writes a width into the image link at `pos` (its start or end). */
export function setImageWidth(view: EditorView, pos: number, width: number): boolean {
    const line = view.state.doc.lineAt(pos);
    const at = pos - line.from;
    const md = new RegExp(IMAGE_LINK.source, 'g');
    for (const m of line.text.matchAll(md)) {
        const start = m.index!;
        if (at < start || at > start + m[0].length) continue;
        const { alt } = splitAlt(m[1]);
        const from = line.from + start + 2;
        view.dispatch({ changes: { from, to: from + m[1].length, insert: `${alt}|${width}` }, userEvent: 'input.resize' });
        return true;
    }
    for (const m of line.text.matchAll(/!\[\[([^\]\n]+)\]\]/g)) {
        const start = m.index!;
        if (at < start || at > start + m[0].length) continue;
        const name = m[1].split('|')[0];
        const from = line.from + start + 3;
        view.dispatch({ changes: { from, to: from + m[1].length, insert: `${name}|${width}` }, userEvent: 'input.resize' });
        return true;
    }
    return false;
}

/** Width from Obsidian's `![alt|300](...)` / `![[pic.png|300]]`, and the alt text without it. */
export function splitAlt(alt: string): { alt: string; width: number | null } {
    const m = /^(.*?)\|\s*(\d{1,4})(?:x\d{1,4})?\s*$/.exec(alt);
    if (m) return { alt: m[1], width: Number(m[2]) };
    if (/^\d{1,4}$/.test(alt.trim())) return { alt: '', width: Number(alt.trim()) };
    return { alt, width: null };
}

/* ------------------------------------------------------------------ */
/* Adding images                                                        */
/* ------------------------------------------------------------------ */

/** The Markdown link for a saved image: relative beside a note, absolute otherwise. */
export function linkFor(path: string, ctx: NoteContext, width: number | null = null): string {
    let target = path;
    if (ctx.dir && path.startsWith(ctx.dir + '/')) target = path.slice(ctx.dir.length + 1);
    if (/[\s()<>]/.test(target)) target = `<${target}>`;
    return `![${width ? `|${width}` : ''}](${target})`;
}

/**
 * The width a PNG was on screen, when it says so. A Retina screenshot is
 * saved at twice the pixels it showed, with 144 dpi recorded in its pHYs
 * chunk (72 dpi is 1x). Shown at its pixel size it would look twice as big
 * as what was captured. Null when the file records no Retina scale.
 */
export function pngDisplayWidth(bytes: Uint8Array): number | null {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (bytes.length < 33 || sig.some((b, i) => bytes[i] !== b)) return null;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = dv.getUint32(16);
    for (let at = 8; at + 12 <= bytes.length; ) {
        const len = dv.getUint32(at);
        const type = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
        if (type === 'pHYs' && len >= 9 && at + 17 <= bytes.length) {
            const perMetre = dv.getUint32(at + 8);
            const unit = bytes[at + 16];
            if (unit !== 1) return null;
            const scale = Math.round((perMetre * 0.0254) / 72);
            return scale >= 2 ? Math.round(width / scale) : null;
        }
        if (type === 'IDAT' || type === 'IEND') return null;
        at += 12 + len;
    }
    return null;
}

async function displayWidth(path: string, bytes?: Uint8Array): Promise<number | null> {
    if (!/\.png$/i.test(path)) return null;
    try {
        bytes ??= new Uint8Array(await invoke<ArrayBuffer>('read_image', { path }));
        return pngDisplayWidth(bytes);
    } catch {
        return null;
    }
}

function stamp(): string {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

const EXT_FOR_MIME: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/bmp': 'bmp',
    'image/svg+xml': 'svg',
    'image/avif': 'avif',
    'image/tiff': 'tiff',
};

/** Writes pasted image bytes beside the note and returns the new file's path. */
export async function saveImageBytes(bytes: Uint8Array, mime: string, ctx: NoteContext): Promise<string> {
    const ext = EXT_FOR_MIME[mime] ?? 'png';
    return invoke<string>('save_image', bytes, {
        headers: {
            'x-note-dir': encodeURIComponent(ctx.dir ?? ''),
            'x-tab-id': encodeURIComponent(ctx.tabId),
            'x-name': encodeURIComponent(`pasted-image-${stamp()}.${ext}`),
        },
    });
}

export async function importImageFile(src: string, ctx: NoteContext): Promise<string> {
    return invoke<string>('import_image', { src, noteDir: ctx.dir, tabId: ctx.tabId, moveFile: false });
}

/** Inserts links to saved images at `pos` (or over the selection), each on its own line. */
export async function insertImageLinks(view: EditorView, paths: string[], pos?: number, known?: Map<string, Uint8Array>) {
    if (paths.length === 0) return;
    const widths = await Promise.all(paths.map((p) => displayWidth(p, known?.get(p))));
    const ctx = view.state.facet(noteContext);
    if (pos !== undefined) pos = Math.min(pos, view.state.doc.length);
    const sel = view.state.selection.main;
    const from = pos ?? sel.from;
    const to = pos ?? sel.to;
    const line = view.state.doc.lineAt(from);
    const before = from > line.from && view.state.sliceDoc(from - 1, from) !== '\n' ? '\n' : '';
    const endLine = view.state.doc.lineAt(to);
    const after = to < endLine.to ? '\n' : '';
    const insert = before + paths.map((p, i) => linkFor(p, ctx, widths[i])).join('\n') + after;
    view.dispatch({
        changes: { from, to, insert },
        selection: EditorSelection.cursor(from + insert.length - after.length),
        userEvent: 'input.paste',
        scrollIntoView: true,
    });
    view.focus();
}

function imageFiles(data: DataTransfer | null | undefined): File[] {
    if (!data) return [];
    const files = Array.from(data.files).filter((f) => f.type.startsWith('image/'));
    if (files.length) return files;
    // Some webviews offer a pasted picture only as a clipboard item.
    return Array.from(data.items)
        .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter((f): f is File => !!f);
}

async function insertFiles(view: EditorView, files: File[], pos?: number) {
    const ctx = view.state.facet(noteContext);
    const paths: string[] = [];
    const known = new Map<string, Uint8Array>();
    for (const file of files) {
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            const path = await saveImageBytes(bytes, file.type, ctx);
            paths.push(path);
            known.set(path, bytes);
        } catch (err) {
            console.error('Could not save image:', err);
        }
    }
    await insertImageLinks(view, paths, pos, known);
}

async function pasteFromSystem(view: EditorView) {
    const ctx = view.state.facet(noteContext);
    try {
        const path = await invoke<string | null>('paste_clipboard_image', {
            noteDir: ctx.dir,
            tabId: ctx.tabId,
            name: `pasted-image-${stamp()}.png`,
        });
        if (path) await insertImageLinks(view, [path]);
    } catch (err) {
        console.error('Could not paste image:', err);
    }
}

/**
 * Paste and drop of image data. A paste that also carries text (copying from
 * Word or Excel gives both the text and a picture of it) pastes the text.
 */
export const imageInput = EditorView.domEventHandlers({
    paste(event, view) {
        const data = event.clipboardData;
        if (!data || data.getData('text/plain') !== '') return false;
        const files = imageFiles(data);
        event.preventDefault();
        if (files.length) void insertFiles(view, files);
        // No text and no image data: the webview may not pass pictures on
        // (copied images often come as TIFF), so read the system clipboard.
        else void pasteFromSystem(view);
        return true;
    },
    drop(event, view) {
        const files = imageFiles(event.dataTransfer);
        if (files.length === 0) return false;
        event.preventDefault();
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? undefined;
        void insertFiles(view, files, pos);
        return true;
    },
});

/** Toolbar: choose image files and link them into the note. */
export async function pickImages(view: EditorView) {
    try {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const chosen = await open({
            multiple: true,
            filters: [{ name: 'Images', extensions: IMAGE_EXTENSIONS }],
        });
        const list = Array.isArray(chosen) ? chosen : chosen ? [chosen] : [];
        await insertImagePaths(view, list);
    } catch (err) {
        console.error('Could not add image:', err);
    }
}

/** Files dropped from Finder (Tauri hands us paths, not File objects). */
export async function insertImagePaths(view: EditorView, files: string[], pos?: number) {
    const ctx = view.state.facet(noteContext);
    const paths: string[] = [];
    for (const f of files.filter(isImagePath)) {
        try {
            paths.push(await importImageFile(f, ctx));
        } catch (err) {
            console.error('Could not add image:', err);
        }
    }
    await insertImageLinks(view, paths, pos);
}

/* ------------------------------------------------------------------ */
/* Saving                                                               */
/* ------------------------------------------------------------------ */

const IMAGE_LINK = /!\[([^\]\n]*)\]\((<[^>\n]+>|[^)\s]+)(\s+"[^"\n]*")?\)/g;

let untitledRoot: Promise<string | null> | null = null;
function untitledDir() {
    untitledRoot ??= invoke<string>('untitled_attachments_dir').catch(() => null);
    return untitledRoot;
}

/**
 * Before a note is saved to `newPath`: images still waiting in the app's
 * folder move beside it, and (on Save As to another folder) the note's
 * relative images are copied along, so its links keep working. Returns the
 * edits to make to the text, or none.
 */
export async function relocateImages(
    content: string,
    tabId: string,
    oldPath: string | null,
    newPath: string
): Promise<{ from: number; to: number; insert: string }[]> {
    if (!content.includes('![')) return [];
    const root = await untitledDir();
    const newDir = dirOf(newPath);
    const oldDir = dirOf(oldPath);
    if (!newDir) return [];
    const oldCtx: NoteContext = { dir: oldDir, tabId };
    const newCtx: NoteContext = { dir: newDir, tabId };
    const changes: { from: number; to: number; insert: string }[] = [];
    const done = new Map<string, string>();

    for (const m of content.matchAll(IMAGE_LINK)) {
        const raw = m[2];
        const clean = cleanTarget(raw);
        if (/^(https?:|data:)/i.test(clean)) continue;
        const abs = resolveTarget(raw, oldCtx);
        if (!abs) continue;
        const waiting = !!root && abs.startsWith(root + '/');
        const relative = !clean.startsWith('/') && !clean.startsWith('file://');
        if (!waiting && !(relative && oldDir && oldDir !== newDir)) continue;
        let dest = done.get(abs);
        if (!dest) {
            try {
                dest = await invoke<string>('import_image', {
                    src: abs,
                    noteDir: newDir,
                    tabId,
                    moveFile: waiting,
                });
            } catch {
                continue;
            }
            if (waiting) forget(abs);
            done.set(abs, dest);
        }
        let target = linkFor(dest, newCtx);
        target = target.slice(target.indexOf('](') + 2, -1);
        const start = m.index! + m[0].indexOf('](') + 2;
        changes.push({ from: start, to: start + raw.length, insert: target });
    }
    return changes;
}

/** Applies edits to a text, in order. */
export function applyChanges(text: string, changes: { from: number; to: number; insert: string }[]) {
    let out = '';
    let pos = 0;
    for (const c of changes) {
        out += text.slice(pos, c.from) + c.insert;
        pos = c.to;
    }
    return out + text.slice(pos);
}
