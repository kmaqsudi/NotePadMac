import React from 'react';
import { useUpdateStore } from '../stores/updateStore';
import './DiskChangedBar.css';
import './UpdateBar.css';

/** The update notice under the toolbar. */
export const UpdateBar: React.FC = () => {
    const { status, version, progress, error, visible, install, dismiss, check } = useUpdateStore();
    if (!visible || status === 'idle') return null;

    let text: React.ReactNode;
    let actions: React.ReactNode = null;
    switch (status) {
        case 'checking':
            text = 'Checking for updates…';
            break;
        case 'uptodate':
            text = `You're up to date: SalmaNotes ${__APP_VERSION__} is the latest version.`;
            break;
        case 'available':
            text = (
                <>
                    <strong>SalmaNotes {version}</strong> is available. You have {__APP_VERSION__}.{' '}
                    <a
                        href={`https://github.com/kmaqsudi/SalmaNotes/releases/tag/app-v${version}`}
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        What's new
                    </a>
                </>
            );
            actions = (
                <>
                    <button className="disk-changed-btn" onClick={dismiss}>Later</button>
                    <button className="disk-changed-btn update-primary" onClick={() => void install()}>
                        Update and Restart
                    </button>
                </>
            );
            break;
        case 'downloading':
        case 'installing':
            text = status === 'installing' ? 'Installing and restarting…' : 'Downloading the update…';
            actions = (
                <span className="update-progress" aria-label="Download progress">
                    <span style={{ width: `${Math.round((progress ?? 0.05) * 100)}%` }} />
                </span>
            );
            break;
        case 'error':
            text = `Couldn't update: ${error ?? 'unknown error'}`;
            actions = (
                <>
                    <button className="disk-changed-btn" onClick={dismiss}>Close</button>
                    <button className="disk-changed-btn" onClick={() => void check(true)}>Try Again</button>
                </>
            );
            break;
    }

    return (
        <div className="disk-changed-bar update-bar" role="status">
            <span className="disk-changed-text">{text}</span>
            {actions && <div className="disk-changed-actions">{actions}</div>}
        </div>
    );
};
