import { useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { flushSession } from '../stores/editorStore';

/**
 * Makes sure the last few keystrokes reach the session backups.
 *
 * The session normally saves half a second after typing stops. When the app
 * is about to quit (⌘Q, the close button, logging out), the backend holds the
 * quit and asks us to save now; we answer with `finish_quit` once the write
 * is done. Losing focus saves immediately too, since that's often the moment
 * before a force-quit or a crash elsewhere.
 */
export const useSessionPersistence = () => {
    useEffect(() => {
        let unlisten: UnlistenFn | undefined;
        let cancelled = false;

        void (async () => {
            try {
                const off = await listen('save-session-before-quit', async () => {
                    try {
                        await flushSession();
                    } finally {
                        await invoke('finish_quit');
                    }
                });
                if (cancelled) off();
                else unlisten = off;
            } catch {
                /* not running under Tauri */
            }
        })();

        const flush = () => void flushSession();
        const onVisibility = () => {
            if (document.visibilityState === 'hidden') flush();
        };
        window.addEventListener('blur', flush);
        document.addEventListener('visibilitychange', onVisibility);

        return () => {
            cancelled = true;
            unlisten?.();
            window.removeEventListener('blur', flush);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, []);
};
