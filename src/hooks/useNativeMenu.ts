import { useEffect, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { useEditorStore } from '../stores/editorStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useUpdateStore } from '../stores/updateStore';
import { useFileOperations } from './useFileOperations';
import { usePrint } from './usePrint';
import { exportHtml, exportPdf } from '../editor/exportNote';
import * as editor from '../editor/bridge';

const isTauri = () => '__TAURI_INTERNALS__' in window;

/**
 * The Mac menu bar (src-tauri/src/menu.rs) mirrors the window's own menus:
 * each item arrives here as a `menu` event carrying its id, and runs the
 * same action as the in-app menu. The View menu's checkmarks follow the
 * settings, however those were changed.
 */
export const useNativeMenu = () => {
    const { handleOpen, handleOpenFolder, handleSave, handleSaveAs } = useFileOperations();
    const print = usePrint();

    // The listener is registered once; it always calls the latest actions.
    const actions = useRef<Record<string, () => void>>({});
    actions.current = {
        'check-updates': () => void useUpdateStore.getState().check(true),
        settings: () => useSettingsStore.getState().toggleSettings(),
        'new-tab': () => useEditorStore.getState().addTab(),
        open: () => void handleOpen(),
        'open-folder': () => void handleOpenFolder(),
        save: () => void handleSave(),
        'save-as': () => void handleSaveAs(),
        'export-html': () => void exportHtml(),
        'export-pdf': () => void exportPdf(),
        print: () => void print(),
        'close-tab': () => {
            const store = useEditorStore.getState();
            const tab = store.getActiveTab();
            if (tab) store.closeTab(tab.id);
        },
        undo: () => editor.undo(),
        redo: () => editor.redo(),
        delete: () => {
            editor.focusEditor();
            document.execCommand('delete');
        },
        find: () => useSettingsStore.getState().toggleFindReplace('find'),
        replace: () => useSettingsStore.getState().toggleFindReplace('replace'),
        'time-date': () => {
            const now = new Date();
            editor.insertText(`${now.toLocaleTimeString()} ${now.toLocaleDateString()}`);
        },
        'code-block': () => editor.toggleCodeBlock(),
        'zoom-in': () => useSettingsStore.getState().zoomIn(),
        'zoom-out': () => useSettingsStore.getState().zoomOut(),
        'zoom-reset': () => useSettingsStore.getState().resetZoom(),
        'word-wrap': () => useSettingsStore.getState().toggleWordWrap(),
        'file-explorer': () => useSettingsStore.getState().toggleExplorer(),
        toolbar: () => useSettingsStore.getState().toggleToolbar(),
        'render-markdown': () => useSettingsStore.getState().toggleRenderMarkdown(),
        'status-bar': () => useSettingsStore.getState().toggleStatusBar(),
    };

    useEffect(() => {
        if (!isTauri()) return;
        let off: UnlistenFn | undefined;
        let cancelled = false;
        listen<string>('menu', (event) => actions.current[event.payload]?.())
            .then((fn) => (cancelled ? fn() : (off = fn)))
            .catch(() => {});
        return () => {
            cancelled = true;
            off?.();
        };
    }, []);

    const wordWrap = useSettingsStore((s) => s.wordWrap);
    const showExplorer = useSettingsStore((s) => s.showExplorer);
    const showToolbar = useSettingsStore((s) => s.showToolbar);
    const renderMarkdown = useSettingsStore((s) => s.renderMarkdown);
    const showStatusBar = useSettingsStore((s) => s.showStatusBar);
    useEffect(() => {
        if (!isTauri()) return;
        invoke('sync_menu_checks', {
            checks: {
                'word-wrap': wordWrap,
                'file-explorer': showExplorer,
                toolbar: showToolbar,
                'render-markdown': renderMarkdown,
                'status-bar': showStatusBar,
            },
        }).catch(() => {});
    }, [wordWrap, showExplorer, showToolbar, renderMarkdown, showStatusBar]);
};
