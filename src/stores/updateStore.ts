/**
 * In-app updates (File → Check for Updates…, and a quiet check on launch).
 *
 * Releases on GitHub carry a signed `latest.json`; the updater plugin reads
 * it, and only installs a download whose signature matches the public key
 * built into the app. Installing replaces the app in place and relaunches.
 */
import { create } from 'zustand';
import type { Update } from '@tauri-apps/plugin-updater';
import { flushSession } from './editorStore';

type Status = 'idle' | 'checking' | 'available' | 'downloading' | 'installing' | 'uptodate' | 'error';

interface UpdateState {
    status: Status;
    /** The newer version on offer. */
    version: string | null;
    /** What's new in it (its CHANGELOG.md section), if the release says. */
    notes: string | null;
    /** 0–1 while downloading, when the size is known. */
    progress: number | null;
    error: string | null;
    /** The bar is shown (a quiet check stays silent unless there is an update). */
    visible: boolean;
    check: (manual: boolean) => Promise<void>;
    install: () => Promise<void>;
    dismiss: () => void;
}

let pending: Update | null = null;

export const useUpdateStore = create<UpdateState>()((set, get) => ({
    status: 'idle',
    version: null,
    notes: null,
    progress: null,
    error: null,
    visible: false,

    check: async (manual) => {
        const { status } = get();
        if (status === 'checking' || status === 'downloading' || status === 'installing') return;
        set({ status: 'checking', error: null, visible: manual || get().visible });
        try {
            const { check } = await import('@tauri-apps/plugin-updater');
            const update = await check();
            if (update) {
                pending = update;
                set({ status: 'available', version: update.version, notes: update.body?.trim() || null, visible: true });
            } else {
                set({ status: 'uptodate', visible: manual });
                if (manual) setTimeout(() => get().status === 'uptodate' && set({ visible: false }), 4000);
            }
        } catch (err) {
            // A quiet check that fails (offline) says nothing.
            set({ status: 'error', error: String(err), visible: manual });
        }
    },

    install: async () => {
        const update = pending;
        if (!update) return;
        set({ status: 'downloading', progress: null, error: null });
        try {
            let total = 0;
            let done = 0;
            await update.downloadAndInstall((event) => {
                if (event.event === 'Started') total = event.data.contentLength ?? 0;
                else if (event.event === 'Progress') {
                    done += event.data.chunkLength;
                    if (total) set({ progress: Math.min(1, done / total) });
                } else if (event.event === 'Finished') set({ status: 'installing', progress: 1 });
            });
            // Unsaved tabs and their cursors come back after the restart.
            await flushSession();
            const { relaunch } = await import('@tauri-apps/plugin-process');
            await relaunch();
        } catch (err) {
            set({ status: 'error', error: String(err), visible: true });
        }
    },

    dismiss: () => set({ visible: false }),
}));
