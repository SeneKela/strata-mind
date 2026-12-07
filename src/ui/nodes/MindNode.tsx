import { memo, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactElement } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { LayoutDirection, MindNode } from "../../model/types";
import type { ItemVisual } from "../../integrations/strataLinks";
import { Icon } from "../Icon";
import { ItemMark } from "../ItemMark";
import { useMind } from "../context";
import { cls, colorOf, TYPE_META } from "../theme";

export interface MindNodeData extends Record<string, unknown> {
	node: MindNode;
	childCount: number;
	dir: LayoutDirection;
	dim: boolean;
	isNew: boolean;
	match: boolean;
	detached: boolean;
	item: ItemVisual | null;
}
export type MindRFNode = Node<MindNodeData, "mind">;

function MindNodeView({ data, selected }: NodeProps<MindRFNode>): ReactElement {
	const { node: n, childCount, dir, dim, isNew, match, detached, item } = data;
	const ctx = useMind();
	const editing = ctx.editingId === n.id;
	const meta = TYPE_META[n.type];
	const tb = dir === "TB";
	const kind = item ? item.typeName : meta.label;
	const aria = `${n.label}, ${kind}${childCount ? `, ${childCount} ${childCount === 1 ? "child" : "children"}` : ""}${n.collapsed ? ", collapsed" : ""}${n.stale ? ", no longer in the note" : ""}${detached ? ", not connected" : ""}`;
	return (
		<div
			className={cls("sm-node", `is-${n.type}`, selected && "is-selected", n.stale && "is-stale", dim && "is-dim", match && "is-match", isNew && "is-new", n.pinned && "is-pinned", editing && "is-editing", detached && "is-detached", item && "has-item")}
			style={{ "--sm-accent": colorOf(n, item?.color) } as CSSProperties}
			role="treeitem"
			aria-label={aria}
			aria-selected={selected}
			aria-expanded={childCount ? !n.collapsed : undefined}
		>
			<Handle type="target" position={tb ? Position.Top : Position.Left} className="sm-handle" />
			<div className="sm-node-head">
				{item ? <ItemMark v={item} className="sm-node-ic" /> : <span className="sm-node-ic"><Icon name={meta.icon} size={13} /></span>}
				{editing ? <span className="sm-node-label sm-node-label-ghost">{n.label}</span> : <span className="sm-node-label">{n.label}</span>}
				{n.pinned && <Icon name="pin" size={12} className="sm-node-pin" />}
				{(n.type !== "root" || item) && <span className={cls("sm-node-type", item && "is-item")}>{kind}</span>}
				{childCount > 0 && (
					<button type="button" className={cls("sm-node-collapse", "nodrag", n.collapsed && "is-collapsed")} aria-label={n.collapsed ? `Expand ${childCount}` : "Collapse"} onClick={(e) => { e.stopPropagation(); ctx.toggleCollapse(n.id); }}>
						<Icon name="chevron-down" size={12} />
						<span className="sm-node-count">{childCount}</span>
					</button>
				)}
			</div>
			{editing ? <Editor n={n} /> : n.summary ? <div className="sm-node-summary">{n.summary}</div> : null}
			<Handle type="source" position={tb ? Position.Bottom : Position.Right} className="sm-handle" />
		</div>
	);
}

function Editor({ n }: { n: MindNode }): ReactElement {
	const ctx = useMind();
	const [label, setLabel] = useState(n.label);
	const [summary, setSummary] = useState(n.summary);
	const wrap = useRef<HTMLDivElement>(null);
	const first = useRef<HTMLInputElement>(null);
	const done = useRef(false);
	useEffect(() => {
		const el = first.current;
		if (!el) return;
		const win = el.ownerDocument.defaultView ?? window;
		let tries = 0;
		let raf = 0;
		const tryFocus = (): void => {
			el.focus({ preventScroll: true });
			if (el.ownerDocument.activeElement === el) el.select();
			else if (tries++ < 20) raf = win.requestAnimationFrame(tryFocus);
		};
		tryFocus();
		return () => win.cancelAnimationFrame(raf);
	}, []);
	const commit = (): void => {
		if (done.current) return;
		done.current = true;
		ctx.commitEdit(n.id, label.trim() || n.label, summary.trim());
	};
	const onKey = (e: KeyboardEvent): void => {
		e.stopPropagation();
		if (e.key === "Escape") {
			done.current = true;
			ctx.cancelEdit();
		} else if (e.key === "Enter" && ((e.target as HTMLElement).tagName === "INPUT" || e.metaKey || e.ctrlKey)) {
			e.preventDefault();
			commit();
		}
	};
	return (
		<div ref={wrap} className="sm-node-editor nodrag nopan nowheel" onBlur={(e) => !wrap.current?.contains(e.relatedTarget) && commit()}>
			<input ref={first} className="sm-node-input" value={label} aria-label="Label" onChange={(e) => setLabel(e.target.value)} onKeyDown={onKey} />
			<textarea className="sm-node-textarea" value={summary} rows={2} placeholder="Summary (optional)" aria-label="Summary" onChange={(e) => setSummary(e.target.value)} onKeyDown={onKey} />
			<div className="sm-node-edit-hint">Enter to save · Esc to cancel</div>
		</div>
	);
}

export const MindNodeComponent = memo(MindNodeView);
