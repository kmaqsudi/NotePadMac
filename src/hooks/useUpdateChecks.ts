import { useEffect } from 'react';
import { useSettingsStore } from '../stores/settingsStore';
import { useUpdateStore } from '../stores/updateStore';

const FIRST_CHECK_MS = 8_000;
const EVERY_MS = 6 * 60 * 60 * 1000;

/** Looks for a new version shortly after launch and every few hours, unless turned off in Settings. */
export const useUpdateChecks = () => {
    const auto = useSettingsStore((s) => s.autoCheckUpdates);
    useEffect(() => {
        // Only the built app can update itself.
        if (!auto || import.meta.env.DEV || !('__TAURI_INTERNALS__' in window)) return;
        const quiet = () => void useUpdateStore.getState().check(false);
        const first = setTimeout(quiet, FIRST_CHECK_MS);
        const every = setInterval(quiet, EVERY_MS);
        return () => {
            clearTimeout(first);
            clearInterval(every);
        };
    }, [auto]);
};
