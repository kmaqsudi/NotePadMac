import React, { useState } from 'react';
import { useUpdateStore } from '../stores/updateStore';
import './DiskChangedBar.css';
import './UpdateBar.css';

/** `**bold**` and `code` in a line of the notes, as text (never as HTML). */
function inline(text: string): React.ReactNode[] {
    return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) => {
        if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>;
        if (/^`[^`]+`$/.test(part)) return <code key={i}>{part.slice(1, -1)}</code>;
        return part;
    });
}

/** The release's "What's new": a list of `- ` items, or paragraphs. */
function Notes({ notes }: { notes: string }) {
    const items: string[] = [];
    for (const line of notes.split('\n')) {
        const t = line.trim();
        if (!t) continue;
        if (/^[-*] /.test(t) || items.length === 0) items.push(t.replace(/^[-*] /, ''));
        else items[items.length - 1] += ' ' + t;
    }
    return (
        <ul className="update-notes-list">
            {items.map((item, i) => (
                <li key={i}>{inline(item)}</li>
            ))}
        </ul>
    );
}

/** The update notice under the toolbar. */
export const UpdateBar: React.FC = () => {
    const { status, version, notes, progress, error, visible, install, dismiss, check } = useUpdateStore();
    const [showNotes, setShowNotes] = useState(false);
    if (!visible || status === 'idle') return null;
    const releaseUrl = `https://github.com/kmaqsudi/SalmaNotes/releases/tag/app-v${version}`;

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
                    {notes ? (
                        <button
                            type="button"
                            className="update-notes-toggle"
                            aria-expanded={showNotes}
                            onClick={() => setShowNotes((v) => !v)}
                        >
                            {showNotes ? "Hide what's new" : "What's new"}
                        </button>
                    ) : (
                        <a href={releaseUrl} target="_blank" rel="noopener noreferrer">
                            What's new
                        </a>
                    )}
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
        <>
            <div className="disk-changed-bar update-bar" role="status">
                <span className="disk-changed-text">{text}</span>
                {actions && <div className="disk-changed-actions">{actions}</div>}
            </div>
            {status === 'available' && notes && showNotes && (
                <div className="update-notes">
                    <div className="update-notes-title">What's new in SalmaNotes {version}</div>
                    <Notes notes={notes} />
                    <a href={releaseUrl} target="_blank" rel="noopener noreferrer">
                        Release page
                    </a>
                </div>
            )}
        </>
    );
};
