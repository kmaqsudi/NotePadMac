/**
 * The one live CodeMirror view, for the parts of the app outside the editor
 * component (menus, shortcuts, Find/Replace) that need to act on the text.
 * Going through the view rather than the store keeps every edit in the
 * editor's own undo history.
 */
import { EditorView } from '@codemirror/view';
import { undo as cmUndo, redo as cmRedo, selectAll as cmSelectAll } from '@codemirror/commands';
import { toggleCodeBlock as cmToggleCodeBlock } from './codeBlocks';
import { InlineFormat, LineFormat, canFormat, insertLink, insertTable, toggleInline, toggleLine } from './formatting';
import { pickImages } from './images';

let current: EditorView | null = null;

export function setEditorView(view: EditorView | null) {
    current = view;
    // Dev builds only: lets browser tests reach the editor.
    if (import.meta.env.DEV) (window as unknown as { __editorView?: EditorView | null }).__editorView = view;
}

export function getEditorView(): EditorView | null {
    return current;
}

export function focusEditor() {
    current?.focus();
}

export function undo() {
    if (current) cmUndo(current);
}

export function redo() {
    if (current) cmRedo(current);
}

export function selectAll() {
    if (!current) return;
    cmSelectAll(current);
    current.focus();
}

/** Types text over the selection, as if it had been typed. */
export function insertText(text: string) {
    const view = current;
    if (!view) return;
    view.dispatch(view.state.replaceSelection(text), { userEvent: 'input', scrollIntoView: true });
    view.focus();
}

/** Selects a range and scrolls it to the middle of the page. Leaves focus alone. */
export function selectRange(from: number, to: number) {
    const view = current;
    if (!view) return;
    view.dispatch({
        selection: { anchor: from, head: to },
        effects: EditorView.scrollIntoView(from, { y: 'center' }),
    });
}

export function replaceRange(from: number, to: number, text: string) {
    const view = current;
    if (!view) return;
    view.dispatch({
        changes: { from, to, insert: text },
        selection: { anchor: from, head: from + text.length },
        userEvent: 'input.replace',
        scrollIntoView: true,
    });
}

/** Applies several replacements as one undoable step (Replace All). */
export function replaceMany(changes: { from: number; to: number; insert: string }[]) {
    const view = current;
    if (!view || changes.length === 0) return;
    view.dispatch({ changes, userEvent: 'input.replace' });
}

export function toggleCodeBlock() {
    const view = current;
    if (!view) return;
    cmToggleCodeBlock(view);
    view.focus();
}

/* ---------- formatting toolbar ---------- */

type Listener = (view: EditorView) => void;
const listeners = new Set<Listener>();

/** Called by the editor after any change of text, selection or settings. */
export function emitEditorUpdate(view: EditorView) {
    for (const l of listeners) l(view);
}

/** Lets the toolbar follow the cursor (which buttons are lit). */
export function onEditorUpdate(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function run(command: (view: EditorView) => unknown) {
    const view = current;
    if (!view || !canFormat(view)) return;
    command(view);
    view.focus();
}

export const formatInline = (fmt: InlineFormat) => run((v) => toggleInline(v, fmt));
export const formatLine = (fmt: LineFormat) => run((v) => toggleLine(v, fmt));
export const formatLink = () => run(insertLink);
export const formatTable = () => run(insertTable);
export const formatImage = () => run((v) => pickImages(v));
