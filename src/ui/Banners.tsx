import type { ReactElement } from "react";
import type { MindMapFile } from "../model/types";
import type { NoteRunState } from "../sync/syncManager";
import { Icon } from "./Icon";

export interface BannersProps { run: NoteRunState; streamedCount: number; sourceExists: boolean; doc: MindMapFile; staleCount: number; onRetry: () => void; onKeepStale: () => void; onRemoveStale: () => void }

export function Banners(p: BannersProps): ReactElement {
	return (
		<div className="sm-banners" aria-live="polite">
			{p.run.generating && (
				<div className="sm-panel sm-banner is-busy">
					<span className="sm-run-dots is-accent"><i /><i /><i /></span>
					<span>{p.run.progress || "Generating…"}</span>
					{p.streamedCount > 0 && <span className="sm-banner-count">{p.streamedCount} nodes</span>}
					<div className="sm-track is-indeterminate"><div className="sm-fill" /></div>
				</div>
			)}
			{!p.run.generating && p.run.error && (
				<div className="sm-panel sm-banner is-error has-action">
					<Icon name="alert-circle" size={14} />
					<span>{p.run.error}</span>
					<button type="button" className="sm-btn is-ghost is-sm" onClick={p.onRetry}>Retry</button>
				</div>
			)}
			{!p.sourceExists && p.doc.sourceNote && (
				<div className="sm-panel sm-banner is-warn">
					<Icon name="file-x" size={14} />
					<span>Source note missing: {p.doc.sourceNote}</span>
				</div>
			)}
			{p.staleCount > 0 && !p.run.generating && (
				<div className="sm-panel sm-banner has-action">
					<span className="sm-stale-dot" />
					<span>{p.staleCount} {p.staleCount === 1 ? "node is" : "nodes are"} no longer in the note</span>
					<button type="button" className="sm-btn is-ghost is-sm" onClick={p.onKeepStale}>Keep</button>
					<button type="button" className="sm-btn is-sm" onClick={p.onRemoveStale}>Remove</button>
				</div>
			)}
		</div>
	);
}
