import { forwardRef, useImperativeHandle, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { useReactFlow, useViewport } from "@xyflow/react";
import type { LayoutDirection } from "../model/types";
import { Icon } from "./Icon";
import { RunButton } from "./RunButton";
import { cls } from "./theme";

export interface ToolbarProps {
	title: string; sourceName: string; sourceExists: boolean; dir: LayoutDirection; generating: boolean; progress: string; hasNodes: boolean;
	onDir: (d: LayoutDirection) => void; onRelayout: () => void; onGenerate: () => void; onCancel: () => void; onOpenSource: () => void; onExport: () => void; onSettings: () => void;
	historyOpen: boolean; versionCount: number; onHistory: () => void;
}

const DIRS: { id: LayoutDirection; label: string; icon: string }[] = [
	{ id: "LR", label: "Left to right", icon: "arrow-right" },
	{ id: "TB", label: "Top to bottom", icon: "arrow-down" },
	{ id: "radial", label: "Radial", icon: "sun" },
];

export function Toolbar(p: ToolbarProps): ReactElement {
	return (
		<div className="sm-panel sm-top" role="toolbar" aria-label="Mind map toolbar">
			<div className="sm-brand">
				<span className={cls("sm-logo", p.generating && "is-running")}><Icon name="git-fork" size={14} /></span>
				<div className="sm-brand-text">
					<span className="sm-title" title={p.title}>{p.title}</span>
					<button type="button" className={cls("sm-source", !p.sourceExists && "is-missing")} onClick={p.onOpenSource} disabled={!p.sourceExists} aria-label={`Open source note ${p.sourceName}`}>
						<Icon name="file-text" size={11} /><span>{p.sourceName || "No source"}</span>
					</button>
				</div>
			</div>
			<span className="sm-sep" />
			<div className="sm-seg" role="group" aria-label="Layout">
				{DIRS.map((d) => (
					<button key={d.id} type="button" aria-pressed={p.dir === d.id} aria-label={d.label} title={d.label} onClick={() => p.onDir(d.id)}><Icon name={d.icon} size={13} /></button>
				))}
			</div>
			<button type="button" className="sm-btn is-ghost is-icon" onClick={p.onRelayout} disabled={!p.hasNodes} title="Re-layout (pinned nodes stay)" aria-label="Re-layout"><Icon name="layout-dashboard" size={15} /></button>
			<button type="button" className={cls("sm-btn is-ghost is-icon sm-history-btn", p.historyOpen && "is-on")} onClick={p.onHistory} aria-pressed={p.historyOpen} title="Version history" aria-label="Version history">
				<Icon name="history" size={15} />
				{p.versionCount > 0 && <span className="sm-count-dot">{p.versionCount}</span>}
			</button>
			<button type="button" className="sm-btn is-ghost is-icon" onClick={p.onExport} disabled={!p.hasNodes} title="Export as .canvas" aria-label="Export as canvas"><Icon name="strata-canvas-export" size={15} /></button>
			<button type="button" className="sm-btn is-ghost is-icon" onClick={p.onSettings} title="Settings" aria-label="Settings"><Icon name="settings-2" size={15} /></button>
			<RunButton running={p.generating} hasNodes={p.hasNodes} disabled={!p.sourceExists} progress={p.progress} onGenerate={p.onGenerate} onStop={p.onCancel} />
		</div>
	);
}

export interface SearchProps { query: string; count: number; index: number; onQuery: (q: string) => void; onNext: (back: boolean) => void }

export const Search = forwardRef<HTMLInputElement, SearchProps>(function Search(p, ref) {
	const input = useRef<HTMLInputElement>(null);
	useImperativeHandle(ref, () => input.current as HTMLInputElement);
	const [focused, setFocused] = useState(false);
	const onKey = (e: KeyboardEvent<HTMLInputElement>): void => {
		e.stopPropagation();
		if (e.key === "Enter") {
			e.preventDefault();
			p.onNext(e.shiftKey);
		} else if (e.key === "Escape") {
			p.onQuery("");
			const canvas = input.current?.closest<HTMLElement>(".sm-canvas");
			if (canvas) canvas.focus({ preventScroll: true });
			else input.current?.blur();
		}
	};
	return (
		<div className={cls("sm-panel sm-search", (focused || p.query) && "is-expanded")} role="search" onMouseDown={(e) => { if (e.target !== input.current) { e.preventDefault(); input.current?.focus(); } }}>
			<span className="sm-search-ic" aria-hidden="true"><Icon name="search" size={15} /></span>
			<input ref={input} type="text" value={p.query} placeholder="Search nodes" aria-label="Search nodes" onChange={(e) => p.onQuery(e.target.value)} onKeyDown={onKey} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} spellCheck={false} />
			{p.query && (
				<>
					<span className="sm-search-count" aria-live="polite">{p.count ? `${p.index + 1}/${p.count}` : "0"}</span>
					<button type="button" className="sm-search-clear" aria-label="Clear search" onMouseDown={(e) => e.preventDefault()} onClick={() => { p.onQuery(""); input.current?.focus(); }}><Icon name="x" size={12} /></button>
				</>
			)}
		</div>
	);
});

export interface ZoomBarProps { canUndo: boolean; canRedo: boolean; onUndo: () => void; onRedo: () => void; reduced: boolean }

export function ZoomBar(p: ZoomBarProps): ReactElement {
	const rf = useReactFlow();
	const { zoom } = useViewport();
	const duration = p.reduced ? 0 : 200;
	return (
		<div className="sm-zoom" role="toolbar" aria-label="Zoom and history">
			<button type="button" onClick={p.onUndo} disabled={!p.canUndo} title="Undo (Ctrl/Cmd+Z)" aria-label="Undo"><Icon name="undo-2" size={15} /></button>
			<button type="button" onClick={p.onRedo} disabled={!p.canRedo} title="Redo (Ctrl/Cmd+Shift+Z)" aria-label="Redo"><Icon name="redo-2" size={15} /></button>
			<span className="sm-zoom-sep" />
			<button type="button" onClick={() => void rf.zoomOut({ duration })} title="Zoom out" aria-label="Zoom out"><Icon name="minus" size={15} /></button>
			<button type="button" className="sm-zoom-pct" onClick={() => void rf.zoomTo(1, { duration })} title="Zoom to 100%">{Math.round(zoom * 100)}%</button>
			<button type="button" onClick={() => void rf.zoomIn({ duration })} title="Zoom in" aria-label="Zoom in"><Icon name="plus" size={15} /></button>
			<span className="sm-zoom-sep" />
			<button type="button" onClick={() => void rf.fitView({ padding: 0.2, duration })} title="Fit view (Shift+1)" aria-label="Fit view"><Icon name="scan" size={15} /></button>
		</div>
	);
}
