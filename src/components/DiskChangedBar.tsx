import React from 'react';
import { useEditorStore } from '../stores/editorStore';
import './DiskChangedBar.css';

/**
 * Shown on a tab restored with unsaved edits whose file was changed by
 * something else while NotepadMac was closed. Nothing is overwritten until
 * you choose.
 */
export const DiskChangedBar: React.FC = () => {
    const tab = useEditorStore((s) => s.tabs.find((t) => t.id === s.activeTabId));
    const resolve = useEditorStore((s) => s.resolveDiskChange);

    if (!tab?.diskChanged) return null;

    return (
        <div className="disk-changed-bar" role="alert">
            <span className="disk-changed-text">
                <strong>{tab.title}</strong> changed on disk after your unsaved edits. Your edits are shown.
            </span>
            <div className="disk-changed-actions">
                <button className="disk-changed-btn" onClick={() => void resolve(tab.id, 'keep')}>
                    Keep my edits
                </button>
                <button className="disk-changed-btn" onClick={() => void resolve(tab.id, 'reload')}>
                    Load the file from disk
                </button>
            </div>
        </div>
    );
};
