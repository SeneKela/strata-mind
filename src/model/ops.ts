/** Pure document operations used by the view (each returns a new document). */
import { findRoot, isRoot, type LayoutDirection, type MindMapFile, type MindNode, type NodeType } from "./types";
import { childrenMap, crossEdge, crossKey, descendants, estimateSize, withTreeEdges } from "./graph";
import { hash } from "../util/text";
import { GAP_CROSS, placeNew } from "../layout/layout";

const uid = (): string => "u" + hash(`${Date.now()}-${Math.random()}`).slice(0, 10);

export function updateNode(doc: MindMapFile, id: string, patch: Partial<MindNode>, markEdited = false): MindMapFile {
	return { ...doc, nodes: doc.nodes.map((n) => (n.id === id ? { ...n, ...patch, userEdited: n.userEdited || (markEdited && !n.userCreated) } : n)) };
}

export function newNode(parent: MindNode | null, label = "New idea", type?: NodeType): MindNode {
	const id = uid();
	const childType: NodeType = !parent ? "root" : parent.type === "root" ? "topic" : parent.type === "topic" ? "subtopic" : "detail";
	return { id, aiKey: id, label, summary: "", type: type ?? childType, parentId: parent?.id ?? null, anchor: {}, position: { x: Number.NaN, y: Number.NaN }, size: estimateSize(label, ""), color: null, collapsed: false, pinned: false, userEdited: false, userCreated: true, userLinked: false, stale: false, item: null, itemManual: false };
}

export function addChild(doc: MindMapFile, parentId: string, dir: LayoutDirection, at?: { x: number; y: number }): { doc: MindMapFile; id: string } {
	const parent = doc.nodes.find((n) => n.id === parentId);
	if (!parent) return { doc, id: "" };
	const node = newNode(parent);
	if (at) node.position = { x: at.x, y: at.y - node.size.h / 2 };
	const nodes = doc.nodes.map((n) => (n.id === parentId && n.collapsed ? { ...n, collapsed: false } : n));
	return { doc: placeNew(withTreeEdges({ ...doc, nodes: [...nodes, node] }), dir), id: node.id };
}

export function addSibling(doc: MindMapFile, id: string, dir: LayoutDirection): { doc: MindMapFile; id: string } {
	const n = doc.nodes.find((x) => x.id === id);
	if (!n) return { doc, id: "" };
	if (!n.parentId) return addChild(doc, id, dir);
	const parent = doc.nodes.find((x) => x.id === n.parentId) ?? null;
	const node = newNode(parent, "New idea", n.type);
	node.position = dir === "TB" ? { x: n.position.x + n.size.w + GAP_CROSS, y: n.position.y } : { x: n.position.x, y: n.position.y + n.size.h + GAP_CROSS };
	return { doc: placeNew(withTreeEdges({ ...doc, nodes: [...doc.nodes, node] }), dir), id: node.id };
}

export function deleteNodes(doc: MindMapFile, ids: string[]): MindMapFile {
	const root = findRoot(doc.nodes);
	const gone = new Set<string>();
	for (const id of ids) {
		if (id === root?.id) continue;
		gone.add(id);
		for (const d of descendants(doc.nodes, id)) gone.add(d);
	}
	if (gone.size === 0) return doc;
	const dismissed = new Set(doc.dismissed);
	for (const n of doc.nodes) if (gone.has(n.id) && !n.userCreated) dismissed.add(n.aiKey);
	return withTreeEdges({ ...doc, nodes: doc.nodes.filter((n) => !gone.has(n.id)), dismissed: [...dismissed], edges: doc.edges.filter((e) => !gone.has(e.source) && !gone.has(e.target)) });
}

/** Remove a connection: cross-link deleted (AI ones remembered); tree link → child branch detached. */
export function deleteEdge(doc: MindMapFile, edgeId: string): MindMapFile {
	const e = doc.edges.find((x) => x.id === edgeId);
	if (!e) return doc;
	if (e.kind === "cross") {
		const byId = new Map(doc.nodes.map((n) => [n.id, n]));
		const a = byId.get(e.source);
		const b = byId.get(e.target);
		const dismissed = !e.userCreated && a && b ? [...doc.dismissed, crossKey(a.aiKey, b.aiKey)] : doc.dismissed;
		return { ...doc, dismissed, edges: doc.edges.filter((x) => x.id !== edgeId) };
	}
	return withTreeEdges({ ...doc, nodes: doc.nodes.map((n) => (n.id === e.target ? { ...n, parentId: null, userLinked: true } : n)) });
}

export function isDetached(n: MindNode): boolean {
	return n.parentId === null && !isRoot(n);
}

export function connect(doc: MindMapFile, source: string, target: string): MindMapFile {
	if (source === target) return doc;
	const t = doc.nodes.find((n) => n.id === target);
	if (t && isDetached(t)) {
		if (descendants(doc.nodes, target).includes(source)) return doc;
		return withTreeEdges({ ...doc, nodes: doc.nodes.map((n) => (n.id === target ? { ...n, parentId: source, userLinked: true } : n)) });
	}
	const exists = doc.edges.some((e) => (e.source === source && e.target === target) || (e.source === target && e.target === source));
	return exists ? doc : { ...doc, edges: [...doc.edges, crossEdge(source, target, null, true)] };
}

export function setPositions(doc: MindMapFile, pos: Map<string, { x: number; y: number }>): MindMapFile {
	let changed = false;
	const nodes = doc.nodes.map((n) => {
		const p = pos.get(n.id);
		if (!p || (Math.round(p.x) === Math.round(n.position.x) && Math.round(p.y) === Math.round(n.position.y))) return n;
		changed = true;
		return { ...n, position: { x: p.x, y: p.y } };
	});
	return changed ? { ...doc, nodes } : doc;
}

export function setSizes(doc: MindMapFile, sizes: Map<string, { w: number; h: number }>): MindMapFile {
	let changed = false;
	const nodes = doc.nodes.map((n) => {
		const s = sizes.get(n.id);
		if (!s || (Math.abs(s.w - n.size.w) < 2 && Math.abs(s.h - n.size.h) < 2)) return n;
		changed = true;
		return { ...n, size: { w: Math.round(s.w), h: Math.round(s.h) } };
	});
	return changed ? { ...doc, nodes } : doc;
}

export function removeStale(doc: MindMapFile): MindMapFile {
	return deleteNodes(doc, doc.nodes.filter((n) => n.stale && !n.pinned && !n.userEdited).map((n) => n.id));
}

export function keepStale(doc: MindMapFile): MindMapFile {
	return { ...doc, nodes: doc.nodes.map((n) => (n.stale ? { ...n, stale: false, userEdited: true } : n)) };
}

export function navigate(doc: MindMapFile, id: string, key: "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight", dir: LayoutDirection): string | null {
	const n = doc.nodes.find((x) => x.id === id);
	if (!n) return null;
	const kids = childrenMap(doc.nodes);
	const tb = dir === "TB";
	if (key === (tb ? "ArrowUp" : "ArrowLeft")) return n.parentId;
	if (key === (tb ? "ArrowDown" : "ArrowRight")) return n.collapsed ? null : ((kids.get(n.id) ?? [])[0]?.id ?? null);
	const sibs = (kids.get(n.parentId) ?? []).slice().sort((a, b) => (tb ? a.position.x - b.position.x : a.position.y - b.position.y));
	const i = sibs.findIndex((s) => s.id === id);
	const j = key === (tb ? "ArrowLeft" : "ArrowUp") ? i - 1 : i + 1;
	return sibs[j]?.id ?? null;
}
