import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useSettingsStore } from '../stores/settingsStore';
import { useEditorStore } from '../stores/editorStore';
import * as editor from '../editor/bridge';
import './FindReplace.css';

export const FindReplace: React.FC = () => {
    const { showFindReplace, findReplaceMode, closeFindReplace } = useSettingsStore();
    const { tabs, activeTabId } = useEditorStore();
    const activeTab = tabs.find((t) => t.id === activeTabId);

    const [searchTerm, setSearchTerm] = useState('');
    const [replaceTerm, setReplaceTerm] = useState('');
    const [matchCase, setMatchCase] = useState(false);
    const [wholeWord, setWholeWord] = useState(false);
    const [currentMatch, setCurrentMatch] = useState(0);

    const findInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (showFindReplace && findInputRef.current) {
            findInputRef.current.focus();
            findInputRef.current.select();
        }
    }, [showFindReplace, findReplaceMode]);

    // Derived rather than kept in state: an effect that set state on every
    // keystroke kept React re-rendering, even with the bar closed.
    const positions = useMemo((): number[] => {
        if (!showFindReplace || !activeTab || !searchTerm) return [];
        const content = activeTab.content;
        const flags = matchCase ? 'g' : 'gi';
        let pattern = searchTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (wholeWord) {
            pattern = `\\b${pattern}\\b`;
        }
        const regex = new RegExp(pattern, flags);
        const found: number[] = [];
        let match;
        while ((match = regex.exec(content)) !== null) {
            found.push(match.index);
        }
        return found;
    }, [showFindReplace, activeTab?.content, searchTerm, matchCase, wholeWord]);

    const totalMatches = positions.length;
    const matchIndex = totalMatches > 0 ? Math.min(currentMatch, totalMatches - 1) : 0;
    const findMatches = () => positions;

    const navigateMatch = (direction: 'next' | 'prev') => {
        const positions = findMatches();
        if (positions.length === 0) return;

        let newIndex = matchIndex;
        if (direction === 'next') {
            newIndex = (matchIndex + 1) % positions.length;
        } else {
            newIndex = (matchIndex - 1 + positions.length) % positions.length;
        }
        setCurrentMatch(newIndex);

        const pos = positions[newIndex];
        editor.selectRange(pos, pos + searchTerm.length);
    };

    const handleReplace = () => {
        if (!activeTab || totalMatches === 0) return;
        const positions = findMatches();
        if (positions.length === 0) return;
        const pos = positions[matchIndex];
        editor.replaceRange(pos, pos + searchTerm.length, replaceTerm);
    };

    const handleReplaceAll = () => {
        if (!activeTab || totalMatches === 0) return;
        const positions = findMatches();
        editor.replaceMany(
            positions.map((pos) => ({ from: pos, to: pos + searchTerm.length, insert: replaceTerm }))
        );
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Escape') {
            closeFindReplace();
        } else if (e.key === 'Enter') {
            e.preventDefault();
            navigateMatch(e.shiftKey ? 'prev' : 'next');
        }
    };

    if (!showFindReplace) return null;

    return (
        <div className="find-replace-bar" onKeyDown={handleKeyDown}>
            <div className="find-row">
                <div className="find-input-group">
                    <input
                        ref={findInputRef}
                        type="text"
                        className="find-input"
                        placeholder="Find"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                    <span className="match-count">
                        {searchTerm ? `${totalMatches > 0 ? matchIndex + 1 : 0} of ${totalMatches}` : 'No results'}
                    </span>
                </div>

                <div className="find-actions">
                    <button
                        className={`find-toggle ${matchCase ? 'active' : ''}`}
                        onClick={() => setMatchCase(!matchCase)}
                        title="Match Case"
                    >
                        Aa
                    </button>
                    <button
                        className={`find-toggle ${wholeWord ? 'active' : ''}`}
                        onClick={() => setWholeWord(!wholeWord)}
                        title="Whole Word"
                    >
                        W
                    </button>
                    <button className="find-btn" onClick={() => navigateMatch('prev')} title="Previous (Shift+Enter)">
                        ↑
                    </button>
                    <button className="find-btn" onClick={() => navigateMatch('next')} title="Next (Enter)">
                        ↓
                    </button>
                    <button className="find-close" onClick={closeFindReplace} title="Close (Esc)">
                        ×
                    </button>
                </div>
            </div>

            {findReplaceMode === 'replace' && (
                <div className="replace-row">
                    <div className="find-input-group">
                        <input
                            type="text"
                            className="find-input"
                            placeholder="Replace"
                            value={replaceTerm}
                            onChange={(e) => setReplaceTerm(e.target.value)}
                        />
                    </div>
                    <div className="find-actions">
                        <button className="find-btn replace-btn" onClick={handleReplace} title="Replace">
                            Replace
                        </button>
                        <button className="find-btn replace-btn" onClick={handleReplaceAll} title="Replace All">
                            All
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};
