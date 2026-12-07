import { useState, type KeyboardEvent, type ReactElement } from "react";
import type { MapVersion } from "../model/types";
import { Icon } from "./Icon";
import { cls } from "./theme";

const REASON_ICON: Record<MapVersion["reason"], string> = { auto: "sparkles", manual: "bookmark", restore: "rotate-ccw" };

export function formatWhen(at: number, now = Date.now()): string {
	const d = new Date(at);
	const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
	const day = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
	const diff = Math.round((day(new Date(now)) - day(d)) / 86400000);
	if (now - at < 60_000) return "Just now";
	if (diff === 0) return `Today ${time}`;
	if (diff === 1) return `Yesterday ${time}`;
	return `${d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: d.getFullYear() === new Date(now).getFullYear() ? undefined : "numeric" })} ${time}`;
}

export interface HistoryProps {
	versions: MapVersion[]; viewingId: string | null; unsaved: boolean; readOnly: boolean;
	onSave: (label: string) => void; onView: (v: MapVersion) => void; onRestore: (v: MapVersion) => void; onDelete: (v: MapVersion) => void; onClose: () => void;
}

export function History(p: HistoryProps): ReactElement {
	const [name, setName] = useState("");
	const save = (): void => {
		p.onSave(name.trim() || "Saved version");
		setName("");
	};
	const onKey = (e: KeyboardEvent<HTMLInputElement>): void => {
		e.stopPropagation();
		if (e.key === "Enter") save();
		if (e.key === "Escape") p.onClose();
	};
	return (
		<aside className="sm-panel sm-history" aria-label="Version history">
			<div className="sm-history-head">
				<Icon name="history" size={15} />
				<span className="sm-history-title">Version history</span>
				<button type="button" className="sm-btn is-ghost is-icon is-sm" onClick={p.onClose} aria-label="Close version history"><Icon name="x" size={14} /></button>
			</div>
			<div className="sm-history-save">
				<input type="text" value={name} placeholder={p.unsaved ? "Name this version (optional)" : "No changes since last version"} aria-label="Version name" onChange={(e) => setName(e.target.value)} onKeyDown={onKey} disabled={p.readOnly} />
				<button type="button" className="sm-btn mod-cta is-sm" onClick={save} disabled={p.readOnly || !p.unsaved}><Icon name="bookmark-plus" size={13} /> Save</button>
			</div>
			<div className="sm-history-list" role="list">
				{p.versions.length === 0 && <div className="sm-history-empty">No versions yet. A version is saved automatically before each regeneration, or save one yourself above.</div>}
				{p.versions.map((v) => {
					const active = v.id === p.viewingId;
					return (
						<div key={v.id} role="listitem" className={cls("sm-history-row", active && "is-active")}>
							<button type="button" className="sm-history-main" onClick={() => p.onView(v)} aria-pressed={active} title="Preview this version">
								<span className={cls("sm-history-ic", `is-${v.reason}`)}><Icon name={REASON_ICON[v.reason]} size={12} /></span>
								<span className="sm-history-text"><span className="sm-history-label">{v.label}</span><span className="sm-history-meta">{formatWhen(v.at)} · {v.nodes.length} nodes</span></span>
							</button>
							{active ? <button type="button" className="sm-btn mod-cta is-sm" onClick={() => p.onRestore(v)}>Restore</button> : <button type="button" className="sm-btn is-ghost is-icon is-sm sm-history-del" onClick={() => p.onDelete(v)} aria-label={`Delete version ${v.label}`} title="Delete version"><Icon name="trash-2" size={13} /></button>}
						</div>
					);
				})}
			</div>
		</aside>
	);
}
