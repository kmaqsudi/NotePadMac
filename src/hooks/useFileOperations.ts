import { useCallback } from 'react';
import { useEditorStore } from '../stores/editorStore';
import { useSettingsStore } from '../stores/settingsStore';
import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { applyChanges, relocateImages } from '../editor/images';
import { getEditorView } from '../editor/bridge';

/**
 * Images still waiting in the app's folder (pasted into an untitled tab), or
 * relative to the old folder on Save As, move or copy beside the new file;
 * the links are rewritten. Returns the text to write.
 */
async function bringImagesAlong(tabId: string, content: string, oldPath: string | null, newPath: string) {
    const changes = await relocateImages(content, tabId, oldPath, newPath);
    if (changes.length === 0) return content;
    const next = applyChanges(content, changes);
    const view = getEditorView();
    const store = useEditorStore.getState();
    if (view && store.activeTabId === tabId && view.state.doc.toString() === content) {
        // Through the editor, so the cursor stays put and it can be undone.
        view.dispatch({ changes, userEvent: 'input.images' });
    } else {
        store.updateContent(tabId, next);
    }
    return next;
}

export const useFileOperations = () => {
    const editorStore = useEditorStore();

    /**
     * Reads a path and shows it in a tab. Deliberately reads the store through
     * getState so this stays referentially stable: the file-open listener keys
     * an effect off it, and subscribing to the store here would re-register
     * that listener on every keystroke.
     */
    const openPath = useCallback(async (path: string) => {
        try {
            const result = await invoke<{ content: string; encoding: string; line_ending: string }>(
                'read_file',
                { path }
            );
            const fileName = path.split('/').pop() || path.split('\\').pop() || 'Untitled';
            useEditorStore.getState().openFileInTab({
                title: fileName,
                filePath: path,
                content: result.content,
                encoding: result.encoding,
                lineEnding: result.line_ending,
            });
            return true;
        } catch (err) {
            console.error('Failed to open file:', err);
            return false;
        }
    }, []);

    const handleOpen = useCallback(async () => {
        try {
            const selected = await open({
                multiple: false,
                filters: [
                    { name: 'Text Files', extensions: ['txt', 'md', 'log', 'json', 'xml', 'csv', 'html', 'css', 'js', 'ts', 'py', 'rs', 'toml', 'yaml', 'yml'] },
                    { name: 'All Files', extensions: ['*'] },
                ],
            });
            if (selected) {
                await openPath(typeof selected === 'string' ? selected : selected);
            }
        } catch (err) {
            console.error('Failed to open file:', err);
        }
    }, [openPath]);

    /** Picks the folder the file explorer shows. */
    const handleOpenFolder = useCallback(async () => {
        try {
            const selected = await open({ directory: true, multiple: false });
            if (typeof selected === 'string') useSettingsStore.getState().setExplorerRoot(selected);
        } catch (err) {
            console.error('Failed to open folder:', err);
        }
    }, []);

    const handleSaveAs = useCallback(async (tabId?: string) => {
        const tab = tabId ? editorStore.tabs.find(t => t.id === tabId) : editorStore.getActiveTab();
        if (!tab) return false;

        try {
            const path = await save({
                defaultPath: tab.title === 'Untitled' ? 'Untitled.txt' : tab.title,
                filters: [
                    { name: 'Text Files', extensions: ['txt'] },
                    { name: 'All Files', extensions: ['*'] },
                ],
            });
            if (path) {
                const content = await bringImagesAlong(tab.id, tab.content, tab.filePath, path);
                await invoke('write_file', {
                    path,
                    content,
                    encoding: tab.encoding,
                    lineEnding: tab.lineEnding,
                });
                const fileName = path.split('/').pop() || path.split('\\').pop() || 'Untitled';
                editorStore.setFilePath(tab.id, path, fileName);
                editorStore.setClean(tab.id);
                return true;
            }
            return false;
        } catch (err) {
            console.error('Failed to save as:', err);
            return false;
        }
    }, [editorStore]);

    const handleSave = useCallback(async (tabId?: string) => {
        const tab = tabId ? editorStore.tabs.find(t => t.id === tabId) : editorStore.getActiveTab();
        if (!tab) return false;

        if (tab.filePath) {
            try {
                await invoke('write_file', {
                    path: tab.filePath,
                    content: tab.content,
                    encoding: tab.encoding,
                    lineEnding: tab.lineEnding,
                });
                editorStore.setClean(tab.id);
                return true;
            } catch (err) {
                console.error('Failed to save:', err);
                return false;
            }
        } else {
            return await handleSaveAs(tab.id);
        }
    }, [editorStore, handleSaveAs]);

    return {
        openPath,
        handleOpen,
        handleOpenFolder,
        handleSave,
        handleSaveAs
    };
};
