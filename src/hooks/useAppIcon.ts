import { useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useSettingsStore } from '../stores/settingsStore';
import classicLogo from '../assets/logo.svg';
import salmaLogo from '../assets/icon-salma.png';

export const APP_ICONS = {
    classic: { label: 'Classic', url: classicLogo },
    salma: { label: 'Salma', url: salmaLogo },
} as const;

/** The logo for the chosen app icon, for the tab bar and Settings. */
export const useLogoUrl = () => APP_ICONS[useSettingsStore((s) => s.appIcon)].url;

/**
 * Applies the chosen icon to the Dock. macOS forgets a runtime icon when the
 * app quits, so this runs on every launch as well as on every change.
 */
export const useAppIcon = () => {
    const appIcon = useSettingsStore((s) => s.appIcon);
    useEffect(() => {
        invoke('set_app_icon', { name: appIcon }).catch((err) => console.error('Failed to set app icon:', err));
    }, [appIcon]);
};
