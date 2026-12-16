import React, { useEffect, useState } from 'react';
import { useEditorStore } from '../stores/editorStore';
import { useSettingsStore } from '../stores/settingsStore';
import { BUILTIN_FONTS, useSystemFonts } from '../hooks/useSystemFonts';
import { FontPicker, FontOption } from './FontPicker';
import { docModeFor } from '../editor/codeBlocks';
import { activeFormats, InlineFormat, LineFormat } from '../editor/formatting';
import * as editor from '../editor/bridge';
import './FormatToolbar.css';

/* Lucide-style icons, 16px. */
const svg = (children: React.ReactNode) => (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);
const Icons = {
    bold: svg(<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8" />),
    italic: svg(<><line x1="19" x2="10" y1="4" y2="4" /><line x1="14" x2="5" y1="20" y2="20" /><line x1="15" x2="9" y1="4" y2="20" /></>),
    underline: svg(<><path d="M6 4v6a6 6 0 0 0 12 0V4" /><line x1="4" x2="20" y1="20" y2="20" /></>),
    strike: svg(<><path d="M16 4H9a3 3 0 0 0-2.83 4" /><path d="M14 12a4 4 0 0 1 0 8H6" /><line x1="4" x2="20" y1="12" y2="12" /></>),
    highlight: svg(<><path d="m9 11-6 6v3h9l3-3" /><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" /></>),
    /* </> and </> on a box, as in Slack. */
    code: svg(<><path d="m8 7-5 5 5 5" /><path d="m16 7 5 5-5 5" /><path d="m14 4-4 16" /></>),
    link: svg(<><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></>),
    bullet: svg(<><line x1="8" x2="21" y1="6" y2="6" /><line x1="8" x2="21" y1="12" y2="12" /><line x1="8" x2="21" y1="18" y2="18" /><line x1="3" x2="3.01" y1="6" y2="6" /><line x1="3" x2="3.01" y1="12" y2="12" /><line x1="3" x2="3.01" y1="18" y2="18" /></>),
    number: svg(<><line x1="10" x2="21" y1="6" y2="6" /><line x1="10" x2="21" y1="12" y2="12" /><line x1="10" x2="21" y1="18" y2="18" /><path d="M4 6h1v4" /><path d="M4 10h2" /><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" /></>),
    task: svg(<><rect x="3" y="5" width="6" height="6" rx="1" /><path d="m3 17 2 2 4-4" /><path d="M13 6h8" /><path d="M13 12h8" /><path d="M13 18h8" /></>),
    quote: svg(<><path d="M17 6H3" /><path d="M21 12H8" /><path d="M21 18H8" /><path d="M3 12v6" /></>),
    codeblock: svg(<><path d="m5.5 3.5-3 3 3 3" /><path d="m12.5 3.5 3 3-3 3" /><path d="m10 2-2 9" /><path d="M18 5h1a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-6" /></>),
    table: svg(<><rect width="18" height="18" x="3" y="3" rx="2" /><path d="M3 9h18" /><path d="M3 15h18" /><path d="M12 3v18" /></>),
    image: svg(<><rect width="18" height="18" x="3" y="3" rx="2" ry="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21" /></>),
};

const INLINE: { fmt: InlineFormat; label: string; key?: string }[] = [
    { fmt: 'bold', label: 'Bold', key: '⌘B' },
    { fmt: 'italic', label: 'Italic', key: '⌘I' },
    { fmt: 'underline', label: 'Underline', key: '⌘U' },
    { fmt: 'strike', label: 'Strikethrough' },
    { fmt: 'highlight', label: 'Highlight' },
    { fmt: 'code', label: 'Inline code' },
];

const LISTS: { fmt: LineFormat; label: string }[] = [
    { fmt: 'bullet', label: 'Bulleted list' },
    { fmt: 'number', label: 'Numbered list' },
    { fmt: 'task', label: 'Checklist' },
    { fmt: 'quote', label: 'Quote' },
];

const SIZES = [10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32, 36];

/** Keeps focus (and the selection) in the editor when a button is pressed. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

export const FormatToolbar: React.FC = () => {
    const showToolbar = useSettingsStore((s) => s.showToolbar);
    const fontFamily = useSettingsStore((s) => s.fontFamily);
    const fontSize = useSettingsStore((s) => s.fontSize);
    const setFontFamily = useSettingsStore((s) => s.setFontFamily);
    const setFontSize = useSettingsStore((s) => s.setFontSize);
    const systemFonts = useSystemFonts();

    // Formatting is for notes; .py and .sh files are shown as code.
    const mode = useEditorStore((s) => {
        const tab = s.tabs.find((t) => t.id === s.activeTabId);
        return tab ? docModeFor(tab.filePath, tab.content) : 'none';
    });
    const enabled = mode === 'prose';

    const [active, setActive] = useState<Set<string>>(new Set());
    useEffect(() => {
        const view = editor.getEditorView();
        if (view) setActive(activeFormats(view.state));
        return editor.onEditorUpdate((v) => {
            const next = activeFormats(v.state);
            setActive((prev) => (prev.size === next.size && [...next].every((f) => prev.has(f)) ? prev : next));
        });
    }, []);

    if (!showToolbar) return null;

    const fontOptions: FontOption[] = [
        ...BUILTIN_FONTS.map((f) => ({ ...f, group: 'Default' })),
        ...systemFonts.map((family) => ({ label: family, value: `"${family}"`, group: 'Installed' })),
    ];
    const sizes = SIZES.includes(fontSize) ? SIZES : [...SIZES, fontSize].sort((a, b) => a - b);
    const heading = (['h1', 'h2', 'h3'] as const).find((h) => active.has(h)) ?? 'p';

    const button = (key: string, label: string, icon: React.ReactNode, onClick: () => void, shortcut?: string) => (
        <button
            key={key}
            className={`fmt-btn ${enabled && active.has(key) ? 'is-active' : ''}`}
            title={shortcut ? `${label} (${shortcut})` : label}
            aria-label={label}
            aria-pressed={enabled && active.has(key)}
            disabled={!enabled}
            onMouseDown={keepFocus}
            onClick={onClick}
            data-fmt={key}
        >
            {icon}
        </button>
    );

    return (
        <div className="format-toolbar" role="toolbar" aria-label="Formatting">
            <select
                className="fmt-select fmt-heading"
                aria-label="Text style"
                title="Text style"
                disabled={!enabled}
                value={heading}
                onChange={(e) => {
                    const v = e.target.value;
                    if (v === 'p') {
                        if (heading !== 'p') editor.formatLine(heading);
                    } else {
                        editor.formatLine(v as LineFormat);
                    }
                }}
            >
                <option value="p">Normal text</option>
                <option value="h1">Heading 1</option>
                <option value="h2">Heading 2</option>
                <option value="h3">Heading 3</option>
            </select>

            <span className="fmt-sep" />
            {INLINE.map(({ fmt, label, key }) => button(fmt, label, Icons[fmt], () => editor.formatInline(fmt), key))}
            {button('codeblock', 'Code block', Icons.codeblock, editor.toggleCodeBlock, '⇧⌘C')}

            <span className="fmt-sep" />
            {button('link', 'Link', Icons.link, editor.formatLink, '⌘K')}
            {LISTS.map(({ fmt, label }) => button(fmt, label, Icons[fmt as keyof typeof Icons], () => editor.formatLine(fmt)))}

            <span className="fmt-sep" />
            {button('table', 'Table', Icons.table, editor.formatTable)}
            {button('image', 'Image', Icons.image, editor.formatImage)}

            <span className="fmt-spacer" />
            <div className="fmt-font" title="Font (whole editor)">
                <FontPicker value={fontFamily} options={fontOptions} onChange={setFontFamily} />
            </div>
            <select
                className="fmt-select fmt-size"
                aria-label="Font size"
                title="Font size (whole editor)"
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
            >
                {sizes.map((s) => (
                    <option key={s} value={s}>
                        {s}
                    </option>
                ))}
            </select>
        </div>
    );
};
