import type { ReactNode } from "react";

interface ListPanelProps {
    id?: string;
    title: string;
    description?: string;
    summary?: ReactNode;
    className?: string;
    heading?: "h2" | "h4";
    children: ReactNode;
}

export default function ListPanel({ id, title, description, summary, className = "", heading: Heading = "h2", children }: ListPanelProps) {
    return (
        <section id={id} className={`list-panel ${className}`}>
            <header className="list-panel-header">
                <Heading className="list-panel-title" tabIndex={id ? -1 : undefined}>
                    {title}
                    {summary != null && <span className="list-panel-count">{summary}</span>}
                </Heading>
                {description && <p>{description}</p>}
            </header>
            <div className="list-panel-content">{children}</div>
        </section>
    );
}
