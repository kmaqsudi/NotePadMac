import { EditorView, WidgetType } from '@codemirror/view';

/*
 * ```mermaid blocks drawn as diagrams. The library is big, so it is loaded
 * the first time a note has a diagram. Diagrams follow the app's theme;
 * `style` and `linkStyle` lines in the diagram still win.
 */

type Mermaid = typeof import('mermaid')['default'];
let loading: Promise<Mermaid> | null = null;
let configured = '';

const THEMES: Record<'dark' | 'light' | 'export', object> = {
    // Dracula, like the editor.
    dark: {
        theme: 'base',
        themeVariables: {
            darkMode: true,
            background: '#282a36',
            primaryColor: '#44475a',
            primaryTextColor: '#f8f8f2',
            primaryBorderColor: '#bd93f9',
            secondaryColor: '#383a59',
            tertiaryColor: '#21222c',
            lineColor: '#6272a4',
            textColor: '#f8f8f2',
            mainBkg: '#44475a',
            clusterBkg: '#343746',
            clusterBorder: '#6272a4',
            edgeLabelBackground: '#282a36',
            titleColor: '#f8f8f2',
            noteBkgColor: '#44475a',
            noteTextColor: '#f8f8f2',
            fontFamily: '-apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif',
        },
    },
    light: { theme: 'default', themeVariables: { fontFamily: '-apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif' } },
    export: { theme: 'default', themeVariables: { fontFamily: '-apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif' } },
};

export type DiagramTheme = keyof typeof THEMES;

export function currentDiagramTheme(): DiagramTheme {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

function load(): Promise<Mermaid> {
    loading ??= import('mermaid').then((m) => m.default);
    loading.catch(() => (loading = null));
    return loading;
}

/** Finished drawings, by theme and source, so redraws are instant. */
const drawn = new Map<string, Promise<string>>();
/** Mermaid's settings are global: one drawing at a time. */
let queue: Promise<unknown> = Promise.resolve();
let seq = 0;

/** The diagram as SVG markup. Rejects with Mermaid's message if it can't be drawn. */
export function renderMermaid(source: string, theme: DiagramTheme): Promise<string> {
    const key = `${theme}\n${source}`;
    let p = drawn.get(key);
    if (p) return p;
    p = queue.then(async () => {
        const mermaid = await load();
        if (configured !== theme) {
            mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', ...THEMES[theme] });
            configured = theme;
        }
        const { svg } = await mermaid.render(`salma-mermaid-${++seq}`, source);
        return svg;
    });
    queue = p.catch(() => {});
    p.catch(() => {
        drawn.delete(key);
        // Mermaid can leave its scratch element behind after an error.
        document.querySelectorAll(`[id^="dsalma-mermaid-"]`).forEach((el) => el.remove());
    });
    drawn.set(key, p);
    if (drawn.size > 100) drawn.delete(drawn.keys().next().value!);
    return p;
}

/** The diagram in place of its ```mermaid block, while the cursor is elsewhere. */
export class MermaidWidget extends WidgetType {
    constructor(
        readonly source: string,
        readonly from: number,
        readonly codeFrom: number,
        readonly theme: DiagramTheme,
    ) {
        super();
    }

    eq(other: MermaidWidget) {
        return other.source === this.source && other.from === this.from && other.codeFrom === this.codeFrom && other.theme === this.theme;
    }

    toDOM(view: EditorView) {
        const wrap = document.createElement('div');
        wrap.className = 'cm-mermaid';
        wrap.title = 'Click to edit';
        wrap.textContent = 'Drawing diagram…';
        wrap.classList.add('is-loading');
        renderMermaid(this.source, this.theme).then(
            (svg) => {
                wrap.classList.remove('is-loading');
                wrap.innerHTML = svg;
                view.requestMeasure();
            },
            (err) => {
                wrap.classList.remove('is-loading');
                wrap.classList.add('is-error');
                const msg = String(err?.message ?? err).split('\n').slice(0, 6).join('\n');
                wrap.textContent = '';
                const title = document.createElement('div');
                title.className = 'cm-mermaid-error-title';
                title.textContent = 'This diagram has a mistake';
                const body = document.createElement('pre');
                body.textContent = msg;
                wrap.append(title, body);
                view.requestMeasure();
            },
        );
        // Clicking the diagram opens its text for editing.
        wrap.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            view.focus();
            view.dispatch({ selection: { anchor: this.codeFrom }, scrollIntoView: true });
        });
        return wrap;
    }

    get estimatedHeight() {
        return 240;
    }

    ignoreEvent() {
        return true;
    }
}
