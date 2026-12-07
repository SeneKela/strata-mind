/** Document → React Flow projection. RF only owns selection and measured sizes. */
import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { applyEdgeChanges, applyNodeChanges, useReactFlow, type EdgeChange, type NodeChange } from "@xyflow/react";
import type { LayoutDirection, MindMapFile, MindNode } from "../../model/types";
import type { ItemVisual } from "../../integrations/strataLinks";
import { isUnmeasured } from "../../model/graph";
import { isDetached, setSizes } from "../../model/ops";
import { placeNew, relayout } from "../../layout/layout";
import type { MindRFNode } from "../nodes/MindNode";
import type { MindRFEdge } from "../edges/MindEdge";
import type { MindStore } from "../store";

export interface ProjectionInput {
	store: MindStore; doc: MindMapFile; hidden: Set<string>; kids: Map<string | null, MindNode[]>; dir: LayoutDirection; query: string;
	matchSet: Set<string>; recent: ReadonlySet<string>; markerId: string; streaming: boolean; itemVisual: (id: string | null) => ItemVisual | null; itemsRev: number;
}

export interface Projection {
	nodes: MindRFNode[];
	edges: MindRFEdge[];
	setNodes: Dispatch<SetStateAction<MindRFNode[]>>;
	setEdges: Dispatch<SetStateAction<MindRFEdge[]>>;
	onNodesChange: (c: NodeChange<MindRFNode>[]) => void;
	onEdgesChange: (c: EdgeChange<MindRFEdge>[]) => void;
}

export function useFlowProjection(p: ProjectionInput): Projection {
	const { store, doc, hidden, kids, dir, query, matchSet, recent, markerId, streaming, itemVisual, itemsRev } = p;
	const rf = useReactFlow<MindRFNode, MindRFEdge>();
	const [nodes, setNodes] = useState<MindRFNode[]>([]);
	const [edges, setEdges] = useState<MindRFEdge[]>([]);

	useEffect(() => {
		setNodes((prev) => {
			const old = new Map(prev.map((n) => [n.id, n]));
			return doc.nodes.filter((n) => !hidden.has(n.id)).map((n): MindRFNode => {
				const o = old.get(n.id);
				return {
					id: n.id, type: "mind",
					position: { x: Number.isFinite(n.position.x) ? n.position.x : 0, y: Number.isFinite(n.position.y) ? n.position.y : 0 },
					data: { node: n, childCount: kids.get(n.id)?.length ?? 0, dir, dim: Boolean(query) && !matchSet.has(n.id), match: matchSet.has(n.id), isNew: recent.has(n.id), detached: isDetached(n), item: itemVisual(n.item) },
					selected: streaming ? false : (o?.selected ?? false),
					measured: o?.measured,
				};
			});
		});
	}, [doc.nodes, hidden, kids, dir, query, matchSet, recent, streaming, itemsRev]);

	useEffect(() => {
		const stale = new Set(doc.nodes.filter((n) => n.stale).map((n) => n.id));
		setEdges((prev) => {
			const old = new Map(prev.map((e) => [e.id, e]));
			return doc.edges.filter((e) => !hidden.has(e.source) && !hidden.has(e.target)).map((e): MindRFEdge => ({
				id: e.id, source: e.source, target: e.target, type: "mind", selected: streaming ? false : (old.get(e.id)?.selected ?? false),
				data: { kind: e.kind, label: e.label, floating: dir === "radial", dim: Boolean(query) && !(matchSet.has(e.source) && matchSet.has(e.target)), stale: stale.has(e.target), marker: markerId },
			}));
		});
	}, [doc.edges, doc.nodes, hidden, dir, query, matchSet, markerId, streaming]);

	const onNodesChange = useCallback((changes: NodeChange<MindRFNode>[]) => {
		setNodes((ns) => applyNodeChanges(changes.filter((c) => c.type !== "remove"), ns));
		const sizes = new Map<string, { w: number; h: number }>();
		for (const c of changes) if (c.type === "dimensions" && c.dimensions) sizes.set(c.id, { w: Math.round(c.dimensions.width), h: Math.round(c.dimensions.height) });
		if (!sizes.size) return;
		for (const [id, s] of sizes) store.measured.set(id, s);
		if (store.state.preview) return;
		const before = store.doc;
		const fresh = new Set(before.nodes.filter((n) => sizes.has(n.id) && isUnmeasured(n) && !n.pinned && !n.userCreated).map((n) => n.id));
		let next = setSizes(before, sizes);
		if (fresh.size && next !== before) {
			const d = next.settingsSnapshot.layout;
			const allFresh = before.nodes.every((n) => fresh.has(n.id) || n.userCreated);
			next = allFresh ? relayout(next, d) : placeNew({ ...next, nodes: next.nodes.map((n) => (fresh.has(n.id) ? { ...n, position: { x: Number.NaN, y: Number.NaN } } : n)) }, d);
			if (allFresh) window.setTimeout(() => void rf.fitView({ padding: 0.2, duration: 0 }), 30);
		}
		store.patchSilently(next);
	}, [store, rf]);

	const onEdgesChange = useCallback((changes: EdgeChange<MindRFEdge>[]) => setEdges((es) => applyEdgeChanges(changes.filter((c) => c.type !== "remove"), es)), []);

	return { nodes, edges, setNodes, setEdges, onNodesChange, onEdgesChange };
}
