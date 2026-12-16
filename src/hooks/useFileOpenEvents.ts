import { useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { useFileOperations } from './useFileOperations';
import { useEditorStore } from '../stores/editorStore';
import { getEditorView } from '../editor/bridge';
import { canFormat } from '../editor/formatting';
import { insertImagePaths, isImagePath } from '../editor/images';

/**
 * Opens files handed to us by macOS: Finder double-click, "Open With", or
 * `open -a SalmaNotes file.txt`. Without this, the file associations declared
 * in tauri.conf.json would launch the app but never show the file.
 */
export const useFileOpenEvents = () => {
    const { openPath } = useFileOperations();

    useEffect(() => {
        let unlisten: UnlistenFn | undefined;
        let cancelled = false;

        void (async () => {
            try {
                // A cold launch fires Opened before this listener exists, so the
                // backend parks those paths for us to drain here.
                const pending = await invoke<string[]>('take_pending_files');
                for (const path of pending) {
                    if (cancelled) return;
                    await openPath(path);
                }
            } catch {
                /* not running under Tauri */
            }

            try {
                const off = await listen<string>('open-file-path', (event) => {
                    void openPath(event.payload);
                });
                if (cancelled) off();
                else unlisten = off;
            } catch {
                /* not running under Tauri */
            }
        })();

        // Files dragged in from Finder. Tauri takes over the drop and hands us
        // paths: images go into the note where they were dropped (not into a
        // code file); anything else opens in a tab.
        let unlistenDrop: UnlistenFn | undefined;
        void (async () => {
            try {
                const { getCurrentWebview } = await import('@tauri-apps/api/webview');
                const off = await getCurrentWebview().onDragDropEvent((event) => {
                    if (event.payload.type !== 'drop') return;
                    const { paths, position } = event.payload;
                    const view = getEditorView();
                    const images = paths.filter(isImagePath);
                    if (view && images.length && canFormat(view)) {
                        const scale = window.devicePixelRatio || 1;
                        const pos = view.posAtCoords({ x: position.x / scale, y: position.y / scale }) ?? undefined;
                        void insertImagePaths(view, images, pos);
                    }
                    for (const path of paths) {
                        if (!isImagePath(path)) void openPath(path);
                    }
                });
                if (cancelled) off();
                else unlistenDrop = off;
            } catch {
                /* not running under Tauri */
            }
        })();

        return () => {
            cancelled = true;
            unlisten?.();
            unlistenDrop?.();
        };
    }, [openPath]);

    // Images pasted into untitled tabs that were then closed without saving.
    useEffect(() => {
        const timer = setTimeout(() => {
            const { tabs, closedTabs } = useEditorStore.getState();
            const live = [...tabs, ...closedTabs].map((t) => t.id);
            invoke('prune_untitled_attachments', { liveTabIds: live }).catch(() => {});
        }, 10_000);
        return () => clearTimeout(timer);
    }, []);
};
