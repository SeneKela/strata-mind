import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactElement } from "react";
import { NODE_TYPES, type MindNode, type NodeType } from "../model/types";
import type { ItemVisual } from "../integrations/strataLinks";
import { Icon } from "./Icon";
import { ItemMark } from "./ItemMark";
import { ItemPicker } from "./ItemPicker";
import { cls, colorOf, SWATCHES, TYPE_META } from "./theme";
import type { PickerData, SummaryRun } from "./host";

export interface InspectorProps {
	node: MindNode;
	isRoot: boolean;
	childCount: number;
	detached: boolean;
	canRegenerate: boolean;
	canSummarize: boolean;
	item: ItemVisual | null;
	picker: PickerData | null;
	canRevealItem: boolean;
	pickRequest: number;
	onRevealItem: (id: string) => void;
	/** Link to an item (id) or unlink (null) — both manual; back to automatic matching (undefined). */
	onSetItem: (id: string | null | undefined) => void;
	onSummarize: (onText: (partial: string) => void) => SummaryRun;
	onPatch: (patch: Partial<MindNode>, edited: boolean) => void;
	onClose: () => void;
	onReveal: () => void;
	onRegenerate: () => void;
	onDelete: () => void;
}

export function Inspector(p: InspectorProps): ReactElement {
	const n = p.node;
	const [label, setLabel] = useState(n.label);
	const [summary, setSummary] = useState(n.summary);
	const [run, setRun] = useState<SummaryRun | null>(null);
	const [aiError, setAiError] = useState<string | null>(null);
	const [picking, setPicking] = useState(false);
	const runRef = useRef<SummaryRun | null>(null);
	useEffect(() => {
		if (p.pickRequest > 0 && p.picker) setPicking(true);
	}, [p.pickRequest]);
	useEffect(() => {
		if (runRef.current) return;
		setLabel(n.label);
		setSummary(n.summary);
	}, [n.id, n.label, n.summary]);
	useEffect(() => {
		setAiError(null);
		setPicking(false);
		return () => {
			runRef.current?.cancel();
			runRef.current = null;
			setRun(null);
		};
	}, [n.id]);

	const generate = (): void => {
		if (runRef.current) {
			runRef.current.cancel();
			return;
		}
		const before = summary;
		setAiError(null);
		const r = p.onSummarize((partial) => {
			if (runRef.current === r && partial) setSummary(partial);
		});
		runRef.current = r;
		setRun(r);
		r.done
			.then((text) => {
				if (runRef.current !== r) return;
				setSummary(text);
				if (text !== n.summary) p.onPatch({ summary: text }, true);
			})
			.catch((e: unknown) => {
				if (runRef.current !== r) return;
				setSummary(before);
				const msg = e instanceof Error ? e.message : "";
				if (!/cancel|stopped/i.test(msg)) setAiError(msg || "Couldn't generate a summary.");
			})
			.finally(() => {
				if (runRef.current === r) {
					runRef.current = null;
					setRun(null);
				}
			});
	};

	const meta = TYPE_META[n.type];
	const commitText = (): void => {
		const l = label.trim() || n.label;
		if (l !== n.label || summary.trim() !== n.summary) p.onPatch({ label: l, summary: summary.trim() }, true);
	};
	const stop = (e: KeyboardEvent): void => e.stopPropagation();
	const showItems = Boolean(p.picker) || Boolean(n.item);

	return (
		<aside className="sm-panel sm-insp" aria-label="Node inspector">
			<div className="sm-insp-head">
				{p.item ? <ItemMark v={p.item} size={30} className="sm-tile" /> : <span className="sm-tile" style={{ "--sm-accent": colorOf(n) } as CSSProperties}><Icon name={meta.icon} size={15} /></span>}
				<input className="sm-insp-name" value={label} aria-label="Label" onChange={(e) => setLabel(e.target.value)} onBlur={commitText} onKeyDown={(e) => { stop(e); if (e.key === "Enter") e.currentTarget.blur(); }} />
				<button type="button" className="sm-btn is-ghost is-icon is-sm" onClick={p.onClose} aria-label="Close inspector"><Icon name="x" size={14} /></button>
			</div>
			<div className="sm-insp-body">
				{p.detached && <div className="sm-callout is-info"><Icon name="unlink" size={13} /><span>Not connected. Drag from another node's handle onto this node to attach it there.</span></div>}
				{n.stale && <div className="sm-callout is-warn"><Icon name="alert-triangle" size={13} /><span>No longer in the note. It stays until you remove it.</span></div>}

				{showItems && (
					<>
						<div className="sm-h sm-h-row">
							<span>Strata Links item</span>
							{n.itemManual && !picking && <button type="button" className="sm-link-mini" onClick={() => p.onSetItem(undefined)} title="Match this node to an item automatically again">Use automatic matching</button>}
						</div>
						{picking && p.picker ? (
							<ItemPicker data={p.picker} current={n.item} initialQuery={p.item ? "" : n.label} onPick={(id) => { p.onSetItem(id); setPicking(false); }} onClose={() => setPicking(false)} />
						) : p.item ? (
							<div className="sm-item-row" style={{ "--sm-item": p.item.color } as CSSProperties}>
								<ItemMark v={p.item} size={28} />
								<span className="sm-item-text">
									<span className="sm-item-name">{p.item.name}</span>
									<span className="sm-item-type">{p.item.typeName} · {n.itemManual ? "linked by you" : "matched automatically"}</span>
								</span>
								<span className="sm-item-actions">
									{p.canRevealItem && <button type="button" className="sm-btn is-ghost is-icon is-sm" onClick={() => p.onRevealItem(p.item?.id ?? "")} aria-label="Open in Strata Links" title="Open in Strata Links"><Icon name="arrow-up-right" size={14} /></button>}
									{p.picker && <button type="button" className="sm-btn is-ghost is-icon is-sm" onClick={() => setPicking(true)} aria-label="Change item" title="Change item"><Icon name="replace" size={14} /></button>}
									<button type="button" className="sm-btn is-ghost is-icon is-sm" onClick={() => p.onSetItem(null)} aria-label="Unlink item" title="Unlink (won't be matched again)"><Icon name="x" size={14} /></button>
								</span>
							</div>
						) : (
							<>
								{n.item && <div className="sm-muted sm-small">The linked item no longer exists in Strata Links.</div>}
								{p.picker && (
									<button type="button" className="sm-item-add" onClick={() => setPicking(true)}>
										<span className="sm-item-add-ic"><Icon name="search" size={13} /></span>
										<span>Link to a person, project, account…</span>
										<kbd>↵</kbd>
									</button>
								)}
							</>
						)}
					</>
				)}

				<div className="sm-h">Type</div>
				<div className="sm-chips" role="radiogroup" aria-label="Type">
					{NODE_TYPES.filter((t) => (p.isRoot ? t === "root" : t !== "root")).map((t: NodeType) => (
						<button key={t} type="button" role="radio" aria-checked={n.type === t} className={cls("sm-chip", n.type === t && "is-on")} style={{ "--sm-accent": TYPE_META[t].color } as CSSProperties} onClick={() => p.onPatch({ type: t }, true)}>
							<span className="sm-chip-dot" />{TYPE_META[t].label}
						</button>
					))}
				</div>
				<div className="sm-h">Color</div>
				<div className="sm-swatches" role="radiogroup" aria-label="Color">
					{SWATCHES.map((c) => <button key={c} type="button" role="radio" aria-checked={n.color === c} aria-label={c} className={cls("sm-swatch", n.color === c && "is-on")} style={{ "--sm-swatch": c } as CSSProperties} onClick={() => p.onPatch({ color: c }, false)} />)}
					<button type="button" className="sm-btn is-ghost is-sm" onClick={() => p.onPatch({ color: null }, false)} disabled={!n.color}>Reset</button>
				</div>
				<div className="sm-h sm-h-row">
					<span>Summary</span>
					<button type="button" className={cls("sm-ai-btn", run && "is-running")} onClick={generate} disabled={!run && !p.canSummarize} title={run ? "Stop" : summary ? "Rewrite the summary with your local model" : "Write a summary with your local model"} aria-label={run ? "Stop generating the summary" : "Generate summary with AI"}>
						{run ? <span className="sm-run-square" /> : <Icon name="sparkles" size={12} />}
						{run ? "Stop" : summary ? "Rewrite" : "Generate"}
					</button>
				</div>
				<div className={cls("sm-summary-wrap", run && "is-generating")}>
					<textarea className="sm-insp-summary" value={summary} rows={3} placeholder={run ? "Writing…" : "Add a summary, or generate one"} aria-label="Summary" aria-busy={Boolean(run)} readOnly={Boolean(run)} onChange={(e) => setSummary(e.target.value)} onBlur={() => !runRef.current && commitText()} onKeyDown={stop} />
				</div>
				{aiError && <div className="sm-ai-error" role="alert">{aiError}</div>}
				{!n.userCreated && (
					<>
						<div className="sm-h">Source</div>
						<button type="button" className="sm-source-row" onClick={p.onReveal} title="Show this item in the note">
							<Icon name="text-cursor-input" size={13} className="sm-muted" />
							<span>
								{n.anchor.heading && <b>{n.anchor.heading}</b>}
								{n.anchor.quote && <span className="sm-muted"> “{n.anchor.quote}”</span>}
								{!n.anchor.heading && !n.anchor.quote && <span className="sm-muted">Show in note</span>}
							</span>
						</button>
					</>
				)}
				<div className="sm-insp-toggles">
					<button type="button" className={cls("sm-toggle", n.pinned && "is-on")} aria-pressed={n.pinned} onClick={() => p.onPatch({ pinned: !n.pinned }, false)}><Icon name="pin" size={12} /> Pinned</button>
					{p.childCount > 0 && <button type="button" className={cls("sm-toggle", n.collapsed && "is-on")} aria-pressed={n.collapsed} onClick={() => p.onPatch({ collapsed: !n.collapsed }, false)}><Icon name="chevrons-down-up" size={12} /> Collapsed</button>}
				</div>
			</div>
			<div className="sm-insp-foot">
				{!p.isRoot && <button type="button" className="sm-btn is-danger is-sm" onClick={p.onDelete}><Icon name="trash-2" size={13} />Delete</button>}
				<button type="button" className="sm-btn is-sm" onClick={p.onRegenerate} disabled={!p.canRegenerate} title="Rebuild this branch from its source section"><Icon name="sparkles" size={13} />Regenerate branch</button>
			</div>
		</aside>
	);
}
