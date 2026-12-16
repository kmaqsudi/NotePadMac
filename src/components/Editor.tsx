import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { Annotation, Compartment, EditorSelection, EditorState, Prec } from '@codemirror/state';
import { EditorView, drawSelection, keymap } from '@codemirror/view';
import { defaultKeymap, history, indentLess, insertTab } from '@codemirror/commands';
import { useEditorStore, Tab } from '../stores/editorStore';
import { useSettingsStore } from '../stores/settingsStore';
import { emitEditorUpdate, setEditorView } from '../editor/bridge';
import { DocMode, docModeFor, languageExtensions, smartEnter } from '../editor/codeBlocks';
import { markdownPreview } from '../editor/markdownPreview';
import { dirOf, imageInput, noteContext, setImageSearchRoot } from '../editor/images';
import { formatKeymap, lineSelectOnTripleClick } from '../editor/formatting';
import './Editor.css';

/** Marks a transaction that mirrors the store into the view, not a user edit. */
const FromStore = Annotation.define<boolean>();

const languageSlot = new Compartment();
const wrapSlot = new Compartment();
const previewSlot = new Compartment();
const noteSlot = new Compartment();

/** The font picker's default. With it, rendered prose uses the system's sans-serif font. */
const DEFAULT_FONT = 'SF Mono, Menlo, Consolas, monospace';
const SANS = "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', 'Segoe UI', Ubuntu, sans-serif";

function previewFor(mode: DocMode) {
    return mode === 'prose' && useSettingsStore.getState().renderMarkdown ? markdownPreview : [];
}

function contextFor(tab: Tab) {
    return noteContext.of({ dir: dirOf(tab.filePath), tabId: tab.id });
}

function firstLineOf(text: string) {
    const nl = text.indexOf('\n');
    return nl === -1 ? text : text.slice(0, nl);
}

/**
 * The CSP nonce Tauri stamps on the page's own style tags. Tauri adds a nonce
 * to the policy's style-src, and once a nonce is there browsers ignore
 * 'unsafe-inline', so CodeMirror's injected <style> (all of its layout: the
 * flex scroller, cursor, selection) would be blocked. Handing CodeMirror the
 * same nonce lets its styles in without loosening the policy. In a plain
 * browser (dev) there is no nonce and nothing to do.
 */
function cspNonce(): string | null {
    const el = document.querySelector<HTMLElement>('style[nonce], script[nonce]');
    return el ? el.nonce || el.getAttribute('nonce') || null : null;
}

/** Cursor offset for a saved 1-based line/column, clamped to the document. */
function offsetFor(state: EditorState, line: number, col: number) {
    const ln = state.doc.line(Math.min(Math.max(1, line), state.doc.lines));
    return ln.from + Math.min(Math.max(0, col - 1), ln.length);
}

export const Editor: React.FC = () => {
    const hostRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    /** Each tab keeps its own editor state, so undo history survives tab switches. */
    const statesRef = useRef(new Map<string, EditorState>());
    /** The content each tab had when it was last in step with the store. */
    const syncedRef = useRef(new Map<string, string>());
    const modeRef = useRef(new Map<string, DocMode>());
    const shownTabRef = useRef<string | null>(null);

    const tabs = useEditorStore((s) => s.tabs);
    const activeTabId = useEditorStore((s) => s.activeTabId);
    const { wordWrap, zoom, fontFamily, fontSize, renderMarkdown } = useSettingsStore();

    const activeTab = tabs.find((t) => t.id === activeTabId);

    /** Built once: the parts that never change between tabs. */
    const baseExtensions = useRef([
        cspNonce() ? EditorView.cspNonce.of(cspNonce()!) : [],
        history(),
        drawSelection(),
        EditorState.allowMultipleSelections.of(false),
        Prec.high(
            keymap.of([
                { key: 'Enter', run: smartEnter },
                { key: 'Tab', run: insertTab, shift: indentLess },
            ])
        ),
        // Undo/redo and the code-block shortcut (⇧⌘C) are left to the app-wide
        // shortcut handler, which calls the same commands; binding them here
        // too would run them twice.
        formatKeymap,
        // Mod-i and Mod-u are Italic and Underline here, not CodeMirror's
        // select-parent and undo-selection.
        keymap.of(defaultKeymap.filter((b) => !['Mod-/', 'Mod-i', 'Mod-u'].includes(b.key ?? ''))),
        lineSelectOnTripleClick,
        imageInput,
        EditorView.updateListener.of((u) => {
            if (u.docChanged || u.selectionSet || u.focusChanged || u.transactions.some((t) => t.reconfigured)) {
                emitEditorUpdate(u.view);
            }
        }),
        EditorView.contentAttributes.of({ spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off' }),
        EditorView.updateListener.of((u) => {
            const id = shownTabRef.current;
            if (!id) return;
            const textChanged = u.docChanged && !u.transactions.some((tr) => tr.annotation(FromStore));
            if (!textChanged && !u.selectionSet && !u.docChanged) return;
            let text: string | null = null;
            if (textChanged) {
                text = u.state.doc.toString();
                syncedRef.current.set(id, text);
            }
            const head = u.state.selection.main.head;
            const line = u.state.doc.lineAt(head);
            useEditorStore.getState().applyEditorChange(id, text, line.number, head - line.from + 1);
        }),
    ]).current;

    const createState = (tab: Tab, mode: DocMode) => {
        const state = EditorState.create({
            doc: tab.content,
            extensions: [
                baseExtensions,
                languageSlot.of(languageExtensions(mode)),
                previewSlot.of(previewFor(mode)),
                noteSlot.of(contextFor(tab)),
                wrapSlot.of(useSettingsStore.getState().wordWrap ? EditorView.lineWrapping : []),
            ],
        });
        const pos = offsetFor(state, tab.cursorLine, tab.cursorCol);
        return state.update({ selection: EditorSelection.cursor(pos) }).state;
    };

    // One view for the life of the component; tabs swap states in and out of it.
    useEffect(() => {
        const view = new EditorView({ parent: hostRef.current! });
        viewRef.current = view;
        setEditorView(view);

        const onScroll = () => {
            const id = shownTabRef.current;
            if (id) useEditorStore.getState().updateScrollTop(id, view.scrollDOM.scrollTop);
        };
        view.scrollDOM.addEventListener('scroll', onScroll, { passive: true });

        return () => {
            view.scrollDOM.removeEventListener('scroll', onScroll);
            setEditorView(null);
            view.destroy();
            viewRef.current = null;
            shownTabRef.current = null;
        };
    }, []);

    // Show the active tab, and keep the view in step if the store's copy of it
    // changes from somewhere other than typing (session restore, reload).
    useLayoutEffect(() => {
        const view = viewRef.current;
        if (!view || !activeTab) return;
        const id = activeTab.id;

        if (shownTabRef.current !== id) {
            const prev = shownTabRef.current;
            if (prev) statesRef.current.set(prev, view.state);

            let state = statesRef.current.get(id);
            if (!state || syncedRef.current.get(id) !== activeTab.content) {
                const mode = docModeFor(activeTab.filePath, activeTab.content);
                modeRef.current.set(id, mode);
                state = createState(activeTab, mode);
            }
            shownTabRef.current = id;
            syncedRef.current.set(id, activeTab.content);
            view.setState(state);
            // The cached state may predate a settings change.
            view.dispatch({
                effects: [
                    wrapSlot.reconfigure(useSettingsStore.getState().wordWrap ? EditorView.lineWrapping : []),
                    previewSlot.reconfigure(previewFor(modeRef.current.get(id) ?? 'prose')),
                    noteSlot.reconfigure(contextFor(activeTab)),
                ],
            });

            const scrollTop = activeTab.scrollTop;
            requestAnimationFrame(() => {
                if (shownTabRef.current === id) view.scrollDOM.scrollTop = scrollTop;
            });
            view.focus();
            return;
        }

        if (syncedRef.current.get(id) !== activeTab.content) {
            const current = view.state.doc.toString();
            if (current !== activeTab.content) {
                view.dispatch({
                    changes: { from: 0, to: view.state.doc.length, insert: activeTab.content },
                    annotations: [FromStore.of(true)],
                });
            }
            syncedRef.current.set(id, activeTab.content);
        }
    }, [activeTab?.id, activeTab?.content]);

    // Whole-file highlighting follows the file name and the shebang line, so
    // Save As "x.py" or typing "#!/usr/bin/env bash" switches the tab over.
    const firstLine = activeTab ? firstLineOf(activeTab.content) : '';
    useEffect(() => {
        const view = viewRef.current;
        if (!view || !activeTab || shownTabRef.current !== activeTab.id) return;
        const mode = docModeFor(activeTab.filePath, activeTab.content);
        if (modeRef.current.get(activeTab.id) === mode) return;
        modeRef.current.set(activeTab.id, mode);
        view.dispatch({
            effects: [languageSlot.reconfigure(languageExtensions(mode)), previewSlot.reconfigure(previewFor(mode))],
        });
    }, [activeTab?.id, activeTab?.filePath, firstLine]);

    // Images resolve against the note's folder, which changes on Save As.
    useEffect(() => {
        const view = viewRef.current;
        if (!view || !activeTab || shownTabRef.current !== activeTab.id) return;
        view.dispatch({ effects: noteSlot.reconfigure(contextFor(activeTab)) });
    }, [activeTab?.id, activeTab?.filePath]);

    const explorerRoot = useSettingsStore((s) => s.explorerRoot);
    useEffect(() => setImageSearchRoot(explorerRoot), [explorerRoot]);

    useEffect(() => {
        const view = viewRef.current;
        const id = shownTabRef.current;
        if (!view || !id) return;
        view.dispatch({ effects: previewSlot.reconfigure(previewFor(modeRef.current.get(id) ?? 'prose')) });
    }, [renderMarkdown]);

    useEffect(() => {
        viewRef.current?.dispatch({
            effects: wrapSlot.reconfigure(wordWrap ? EditorView.lineWrapping : []),
        });
    }, [wordWrap]);

    // Font changes alter line heights; let CodeMirror measure again.
    useEffect(() => {
        viewRef.current?.requestMeasure();
    }, [fontFamily, fontSize, zoom, renderMarkdown]);

    // Forget closed tabs.
    useEffect(() => {
        const live = new Set(tabs.map((t) => t.id));
        for (const map of [statesRef.current, syncedRef.current, modeRef.current]) {
            for (const key of map.keys()) if (!live.has(key)) map.delete(key);
        }
    }, [tabs.length]);

    const scaledFontSize = (fontSize * zoom) / 100;

    return (
        <div
            className="editor-container"
            ref={hostRef}
            style={
                {
                    '--editor-font': fontFamily,
                    '--prose-font': fontFamily === DEFAULT_FONT ? SANS : fontFamily,
                    '--editor-font-size': `${scaledFontSize}px`,
                    display: activeTab ? undefined : 'none',
                } as React.CSSProperties
            }
        />
    );
};
