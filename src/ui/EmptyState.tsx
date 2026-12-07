import { useState, type ReactElement } from "react";
import type { NoteRunState } from "../sync/syncManager";
import { Icon } from "./Icon";
import { RunButton } from "./RunButton";
import { cls } from "./theme";

export interface EmptyStateProps { run: NoteRunState; sourceExists: boolean; sourceName: string; onGenerate: () => void; onStop: () => void }

export function EmptyState(p: EmptyStateProps): ReactElement {
	return (
		<div className="sm-overlay">
			<div className="sm-panel sm-empty">
				<span className={cls("sm-empty-icon", p.run.generating && "is-running")}><Icon name="git-fork" size={22} /></span>
				<div className="sm-empty-title">{p.run.generating ? "Building your mind map" : "No mind map yet"}</div>
				<div className="sm-muted sm-small">{p.run.generating ? "Nodes appear as soon as your local model writes them. Hover the button to stop." : p.sourceExists ? `Strata Mind reads “${p.sourceName}” with your local model and maps its ideas.` : "Open a note and use the mind map icon in its header."}</div>
				{p.sourceExists && <RunButton running={p.run.generating} hasNodes={false} disabled={false} progress={p.run.progress} onGenerate={p.onGenerate} onStop={p.onStop} />}
			</div>
		</div>
	);
}

export function ParseErrorState(p: { error: string; raw: string; preset: string }): ReactElement {
	const [showRaw, setShowRaw] = useState(false);
	return (
		<div className={cls("sm-canvas", `is-${p.preset}`)}>
			<div className="sm-overlay">
				<div className="sm-panel sm-empty">
					<span className="sm-empty-icon is-warn"><Icon name="file-warning" size={22} /></span>
					<div className="sm-empty-title">This mind map can't be read</div>
					<div className="sm-muted sm-small">{p.error}</div>
					<div className="sm-muted sm-small">The file was left untouched.</div>
					<button type="button" className="sm-btn" onClick={() => setShowRaw(!showRaw)}>{showRaw ? "Hide raw JSON" : "Show raw JSON"}</button>
					{showRaw && <pre className="sm-raw">{p.raw}</pre>}
				</div>
			</div>
		</div>
	);
}
