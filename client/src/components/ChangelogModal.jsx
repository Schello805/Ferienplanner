import React from 'react';

function parseChangelog(markdown) {
    const sections = [];
    let current = null;

    for (const rawLine of String(markdown || '').split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('# ')) continue;

        if (line.startsWith('## ')) {
            const heading = line.slice(3).trim();
            const [versionPart, datePart] = heading.split(/\s+[–-]\s+/);
            current = {
                title: versionPart || heading,
                date: datePart || '',
                items: [],
            };
            sections.push(current);
            continue;
        }

        if (line.startsWith('- ')) {
            if (!current) {
                current = { title: 'Änderungen', date: '', items: [] };
                sections.push(current);
            }
            current.items.push(line.slice(2).trim());
        } else if (current && current.items.length > 0) {
            current.items[current.items.length - 1] += ` ${line}`;
        }
    }

    return sections;
}

function renderInlineText(text) {
    const parts = String(text || '').split(/(`[^`]+`)/g);
    return parts.map((part, index) => {
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
            return (
                <code
                    key={index}
                    className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-sky-700 dark:bg-slate-800/90 dark:text-sky-300"
                >
                    {part.slice(1, -1)}
                </code>
            );
        }
        return <React.Fragment key={index}>{part}</React.Fragment>;
    });
}

export const ChangelogModal = ({ open, onClose, version }) => {
    const [content, setContent] = React.useState('');
    const [loading, setLoading] = React.useState(false);
    const [error, setError] = React.useState('');

    React.useEffect(() => {
        if (!open) return undefined;
        const handleKeyDown = (event) => {
            if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [open, onClose]);

    React.useEffect(() => {
        if (!open) return;

        let cancelled = false;
        const load = async () => {
            setLoading(true);
            setError('');
            try {
                const response = await fetch('/CHANGELOG.md', { cache: 'no-store' });
                const text = await response.text();
                if (!response.ok) {
                    throw new Error('Changelog konnte nicht geladen werden');
                }
                if (cancelled) return;
                setContent(text);
            } catch (e) {
                if (cancelled) return;
                setError(e?.message || 'Changelog konnte nicht geladen werden');
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        load();
        return () => {
            cancelled = true;
        };
    }, [open]);

    const sections = React.useMemo(() => parseChangelog(content), [content]);

    if (!open) return null;

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 px-4 py-6 backdrop-blur-xs" onMouseDown={onClose}>
            <div
                className="flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-slate-950"
                onMouseDown={(event) => event.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-label="Changelog"
            >
                <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 bg-slate-50/80 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900/60">
                    <div>
                        <div className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-white">Changelog</div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Aktuelle Revision: {version}</div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                    >
                        Schließen
                    </button>
                </div>

                <div className="overflow-y-auto px-5 py-4">
                    {loading ? (
                        <div className="text-[12px] text-slate-600 dark:text-slate-300">Lade Changelog…</div>
                    ) : error ? (
                        <div className="text-[12px] text-rose-700 dark:text-rose-200">{error}</div>
                    ) : sections.length > 0 ? (
                        <div className="space-y-4">
                            {sections.map((section, sectionIndex) => (
                                <section
                                    key={`${section.title}-${section.date}`}
                                    className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-900/50"
                                >
                                    <div className="flex flex-wrap items-center gap-2 border-b border-slate-200/70 pb-2.5 dark:border-slate-800">
                                        <span
                                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-bold ${
                                                sectionIndex === 0
                                                    ? 'bg-sky-500/15 text-sky-700 ring-1 ring-sky-500/30 dark:bg-sky-400/15 dark:text-sky-300 dark:ring-sky-400/30'
                                                    : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                                            }`}
                                        >
                                            {section.title}
                                        </span>
                                        {section.date && (
                                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                                {section.date}
                                            </span>
                                        )}
                                    </div>
                                    <ul className="mt-3 space-y-2">
                                        {section.items.map((item, itemIndex) => (
                                            <li
                                                key={itemIndex}
                                                className="flex items-start gap-2.5 text-[12px] leading-relaxed text-slate-700 dark:text-slate-200"
                                            >
                                                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500/80 dark:bg-sky-400/80" />
                                                <span>{renderInlineText(item)}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </section>
                            ))}
                        </div>
                    ) : (
                        <pre className="whitespace-pre-wrap font-sans text-[12px] leading-relaxed text-slate-700 dark:text-slate-200">{content}</pre>
                    )}
                </div>
            </div>
        </div>
    );
};
