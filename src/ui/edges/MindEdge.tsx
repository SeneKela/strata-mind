import { memo, type ReactElement } from "react";
import { EdgeLabelRenderer, getBezierPath, Position, useInternalNode, type Edge, type EdgeProps, type InternalNode } from "@xyflow/react";
import { cls } from "../theme";
import { Icon } from "../Icon";
import { useMind } from "../context";

export interface MindEdgeData extends Record<string, unknown> { kind: "tree" | "cross"; label: string | null; floating: boolean; dim: boolean; stale: boolean; marker: string }
export type MindRFEdge = Edge<MindEdgeData, "mind">;

function borderPoint(a: InternalNode, b: InternalNode): { x: number; y: number; pos: Position } {
	const aw = a.measured.width ?? 240, ah = a.measured.height ?? 88, bw = b.measured.width ?? 240, bh = b.measured.height ?? 88;
	const ac = { x: a.internals.positionAbsolute.x + aw / 2, y: a.internals.positionAbsolute.y + ah / 2 };
	const bc = { x: b.internals.positionAbsolute.x + bw / 2, y: b.internals.positionAbsolute.y + bh / 2 };
	const dx = bc.x - ac.x, dy = bc.y - ac.y;
	const sx = aw / 2 / Math.max(Math.abs(dx), 1e-6), sy = ah / 2 / Math.max(Math.abs(dy), 1e-6);
	const s = Math.min(sx, sy);
	return { x: ac.x + dx * s, y: ac.y + dy * s, pos: sx < sy ? (dx > 0 ? Position.Right : Position.Left) : dy > 0 ? Position.Bottom : Position.Top };
}

function MindEdgeView(p: EdgeProps<MindRFEdge>): ReactElement {
	const src = useInternalNode(p.source);
	const tgt = useInternalNode(p.target);
	const ctx = useMind();
	const d = p.data;
	let sx = p.sourceX, sy = p.sourceY, tx = p.targetX, ty = p.targetY, sp = p.sourcePosition, tp = p.targetPosition;
	if ((d?.floating || d?.kind === "cross") && src && tgt) {
		const a = borderPoint(src, tgt);
		const b = borderPoint(tgt, src);
		[sx, sy, sp, tx, ty, tp] = [a.x, a.y, a.pos, b.x, b.y, b.pos];
	}
	const [path, lx, ly] = getBezierPath({ sourceX: sx, sourceY: sy, sourcePosition: sp, targetX: tx, targetY: ty, targetPosition: tp, curvature: 0.35 });
	const removable = p.selected && !ctx.readOnly;
	return (
		<>
			<path d={path} fill="none" className="react-flow__edge-interaction" strokeOpacity={0} strokeWidth={18} />
			<path id={p.id} d={path} fill="none" className={cls("react-flow__edge-path", "sm-edge", d?.kind === "cross" && "is-cross", d?.dim && "is-dim", d?.stale && "is-stale", p.selected && "is-selected")} markerEnd={d?.marker ? `url(#${d.marker})` : undefined} />
			{(d?.label || removable) && (
				<EdgeLabelRenderer>
					<div className={cls("sm-edge-label", "nodrag", "nopan", d?.dim && "is-dim", p.selected && "is-selected", !d?.label && "is-bare")} style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }}>
						{d?.label && <span>{d.label}</span>}
						{removable && (
							<button type="button" className="sm-edge-remove" title={d?.kind === "cross" ? "Remove connection (Delete)" : "Disconnect this branch (Delete)"} aria-label="Remove connection" onClick={(e) => { e.stopPropagation(); ctx.removeEdge(p.id); }}>
								<Icon name="x" size={11} />
							</button>
						)}
					</div>
				</EdgeLabelRenderer>
			)}
		</>
	);
}

export const MindEdgeComponent = memo(MindEdgeView);
