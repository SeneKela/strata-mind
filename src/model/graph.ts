/** Graph identity, diff/merge and tree helpers (pure, deterministic). */
import { findRoot, type AiGraph, type AiNode, type MindEdge, type MindMapFile, type MindNode, type Size } from "./types";
import { hash, normalize } from "../util/text";

export const ROOT_AI_KEY = hash("__strata_mind_root__");

export function aiKeyFor(label: string, parentAiKey: string | null): string {
	return parentAiKey === null ? ROOT_AI_KEY : hash(`${normalize(label)}|${parentAiKey}`);
}

/** A person/project/account node keeps the same identity whatever its label or parent. */
export function itemAiKey(itemId: string): string {
	return hash(`item:${itemId}`);
}

export function computeAiKeys(g: AiGraph, rootAiKey: string = ROOT_AI_KEY): Map<string, string> {
	const out = new Map<string, string>();
	const used = new Set<string>();
	const byParent = groupBy(g.nodes, (n) => n.parent);
	const root = g.nodes.find((n) => n.parent === null);
	if (!root) return out;
	out.set(root.key, rootAiKey);
	used.add(rootAiKey);
	const queue: AiNode[] = [root];
	while (queue.length) {
		const n = queue.shift() as AiNode;
		const parentKey = out.get(n.key) as string;
		for (const c of byParent.get(n.key) ?? []) {
			let k = c.item && !used.has(itemAiKey(c.item)) ? itemAiKey(c.item) : aiKeyFor(c.label, parentKey);
			let i = 2;
			while (used.has(k)) k = hash(`${k}#${i++}`);
			out.set(c.key, k);
			used.add(k);
			queue.push(c);
		}
	}
	return out;
}

const NODE_MIN_W = 240;
const NODE_MAX_W = 380;

/** Heuristic size (cards hug content); the view replaces it with the measured DOM size. */
export function estimateSize(label: string, summary: string): Size {
	const labelW = label.length * 7.8 + 130;
	const summaryW = summary ? summary.length * 6.4 + 62 : 0;
	const w = Math.round(Math.min(NODE_MAX_W, Math.max(NODE_MIN_W, labelW, summaryW)));
	const lines = summary ? Math.min(3, Math.ceil((summary.length * 6.4) / (w - 62))) : 0;
	return { w, h: Math.round(50 + (lines ? 6 + lines * 17 : 0)) };
}

export function withMeasuredSizes(file: MindMapFile, measured: ReadonlyMap<string, Size>): MindMapFile {
	if (!measured.size) return file;
	return { ...file, nodes: file.nodes.map((n) => {
		const m = measured.get(n.id);
		return m && (m.w !== n.size.w || m.h !== n.size.h) ? { ...n, size: { ...m } } : n;
	}) };
}

export function isUnmeasured(n: MindNode): boolean {
	const e = estimateSize(n.label, n.summary);
	return n.size.w === e.w && n.size.h === e.h;
}

export interface MergeOptions { scopeId?: string; staleMode: "keep" | "delete"; partial?: boolean }
export interface MergeResult { file: MindMapFile; added: string[]; updated: number; staled: number; removed: number }

/** Merge a fresh AI graph into a saved map, preserving manual work. Item nodes are matched by item. */
export function mergeGraph(existing: MindMapFile, ai: AiGraph, opts: MergeOptions): MergeResult {
	const nodes = existing.nodes.map((n) => ({ ...n, position: { ...n.position }, size: { ...n.size }, anchor: { ...n.anchor } }));
	const byId = new Map(nodes.map((n) => [n.id, n]));
	const existingRoot = findRoot(nodes);
	const scope = opts.scopeId ? byId.get(opts.scopeId) : existingRoot;
	const isBranch = Boolean(opts.scopeId);
	const scopeAiKey = scope?.aiKey ?? ROOT_AI_KEY;

	const keys = computeAiKeys(ai, scopeAiKey);
	const aiRoot = ai.nodes.find((n) => n.parent === null);
	const inScope = isBranch && scope ? new Set(descendants(nodes, scope.id)) : new Set(nodes.map((n) => n.id));
	const candidates = nodes.filter((n) => !n.userCreated && (inScope.has(n.id) || n === scope));
	const byAiKey = new Map(candidates.map((n) => [n.aiKey, n]));
	const byItem = new Map<string, MindNode>();
	for (const n of candidates) if (n.item && !byItem.has(n.item)) byItem.set(n.item, n);

	const keyToId = new Map<string, string>();
	const matched = new Set<string>();
	const added: string[] = [];
	let updated = 0;

	const dismissed = new Set(existing.dismissed);
	const skipped = new Set<string>();
	for (const a of bfs(ai)) {
		const aiKey = keys.get(a.key);
		if (!aiKey) continue;
		if ((dismissed.has(aiKey) || (a.parent !== null && skipped.has(a.parent))) && a !== aiRoot) {
			skipped.add(a.key);
			continue;
		}
		const parentId = a.parent === null ? (scope?.parentId ?? null) : (keyToId.get(a.parent) ?? null);
		const isAiRoot = a === aiRoot;
		let hit = isAiRoot && scope ? scope : (byAiKey.get(aiKey) ?? (a.item ? byItem.get(a.item) : undefined));
		if (hit && matched.has(hit.id) && !(isAiRoot && scope)) hit = undefined;
		const anchor = { heading: a.sourceHeading, quote: a.sourceQuote };
		if (hit) {
			matched.add(hit.id);
			keyToId.set(a.key, hit.id);
			const keepText = hit.userEdited || (isAiRoot && isBranch);
			if (!keepText && (hit.label !== a.label || hit.summary !== a.summary || hit.type !== a.type)) {
				hit.label = a.label;
				hit.summary = a.summary;
				hit.type = isAiRoot && !isBranch ? "root" : a.type;
				updated++;
			}
			if (a.item && !hit.itemManual) hit.item = a.item;
			if (!isAiRoot || !isBranch) {
				hit.anchor = anchor;
				if (!isAiRoot && !hit.userLinked) hit.parentId = parentId;
			}
			hit.stale = false;
			continue;
		}
		let id = aiKey;
		let i = 2;
		while (byId.has(id)) id = `${aiKey}-${i++}`;
		const node: MindNode = {
			id, aiKey, label: a.label, summary: a.summary,
			type: isAiRoot && !isBranch ? "root" : a.type,
			parentId, anchor,
			position: { x: Number.NaN, y: Number.NaN },
			size: estimateSize(a.label, a.summary),
			color: null, collapsed: false, pinned: false, userEdited: false, userCreated: false, userLinked: false, stale: false,
			item: a.item ?? null, itemManual: false,
		};
		nodes.push(node);
		byId.set(id, node);
		keyToId.set(a.key, id);
		matched.add(id);
		added.push(id);
	}

	let staled = 0;
	const removedIds = new Set<string>();
	for (const n of nodes) {
		if (opts.partial || n.userCreated || matched.has(n.id) || (scope && !inScope.has(n.id))) continue;
		if (opts.staleMode === "delete" && !n.userEdited && !n.pinned) removedIds.add(n.id);
		else if (!n.stale) {
			n.stale = true;
			staled++;
		}
	}
	let kept = nodes.filter((n) => !removedIds.has(n.id));
	for (const n of kept) {
		let p = n.parentId;
		while (p && removedIds.has(p)) p = byId.get(p)?.parentId ?? null;
		n.parentId = p;
	}
	const root = findRoot(kept);
	if (root) for (const n of kept) if (n !== root && n.parentId === null && !n.userLinked) n.parentId = root.id;
	kept = kept.filter((n) => n.parentId !== null || n === root || n.userLinked);
	// A node can't be its own ancestor after re-parenting by item: break any cycle.
	const keptById = new Map(kept.map((n) => [n.id, n]));
	for (const n of kept) {
		const seen = new Set<string>([n.id]);
		let p = n.parentId;
		while (p) {
			if (seen.has(p)) {
				n.parentId = root && root !== n ? root.id : null;
				break;
			}
			seen.add(p);
			p = keptById.get(p)?.parentId ?? null;
		}
	}

	const ids = new Set(kept.map((n) => n.id));
	const userCross = existing.edges.filter((e) => e.kind === "cross" && e.userCreated && ids.has(e.source) && ids.has(e.target));
	const aiCrossOld = existing.edges.filter((e) => e.kind === "cross" && !e.userCreated && ids.has(e.source) && ids.has(e.target) && isBranch && !(inScope.has(e.source) && inScope.has(e.target)));
	const aiKeyOf = new Map(kept.map((n) => [n.id, n.aiKey]));
	const aiCrossNew: MindEdge[] = ai.crossLinks.flatMap((l) => {
		const s = keyToId.get(l.from);
		const t = keyToId.get(l.to);
		if (!s || !t || s === t || !ids.has(s) || !ids.has(t)) return [];
		if (dismissed.has(crossKey(aiKeyOf.get(s) ?? s, aiKeyOf.get(t) ?? t))) return [];
		return [crossEdge(s, t, l.label ?? null, false)];
	});
	const file: MindMapFile = { ...existing, title: isBranch ? existing.title : ai.title || existing.title, nodes: kept, edges: dedupeEdges([...treeEdges(kept), ...userCross, ...aiCrossOld, ...aiCrossNew]) };
	return { file, added, updated, staled, removed: removedIds.size };
}

export function treeEdges(nodes: MindNode[]): MindEdge[] {
	const ids = new Set(nodes.map((n) => n.id));
	return nodes.filter((n) => n.parentId && ids.has(n.parentId)).map((n) => ({ id: `t:${n.parentId}>${n.id}`, source: n.parentId as string, target: n.id, label: null, kind: "tree" as const, userCreated: n.userCreated }));
}

export function crossKey(aAiKey: string, bAiKey: string): string {
	return aAiKey < bAiKey ? `x:${aAiKey}|${bAiKey}` : `x:${bAiKey}|${aAiKey}`;
}

export function crossEdge(source: string, target: string, label: string | null, userCreated: boolean): MindEdge {
	return { id: `x:${source}>${target}`, source, target, label, kind: "cross", userCreated };
}

function dedupeEdges(edges: MindEdge[]): MindEdge[] {
	const seen = new Map<string, MindEdge>();
	for (const e of edges) if (!seen.has(e.id)) seen.set(e.id, e);
	return [...seen.values()];
}

export function withTreeEdges(file: MindMapFile): MindMapFile {
	const ids = new Set(file.nodes.map((n) => n.id));
	const cross = file.edges.filter((e) => e.kind === "cross" && ids.has(e.source) && ids.has(e.target));
	return { ...file, edges: dedupeEdges([...treeEdges(file.nodes), ...cross]) };
}

export function childrenMap(nodes: MindNode[]): Map<string | null, MindNode[]> {
	return groupBy(nodes, (n) => n.parentId);
}

export function descendants(nodes: MindNode[], id: string): string[] {
	const kids = childrenMap(nodes);
	const out: string[] = [];
	const seen = new Set<string>([id]);
	const stack = [...(kids.get(id) ?? [])];
	while (stack.length) {
		const n = stack.pop() as MindNode;
		if (seen.has(n.id)) continue;
		seen.add(n.id);
		out.push(n.id);
		stack.push(...(kids.get(n.id) ?? []));
	}
	return out;
}

export function hiddenIds(nodes: MindNode[]): Set<string> {
	const hidden = new Set<string>();
	for (const n of nodes) if (n.collapsed) for (const d of descendants(nodes, n.id)) hidden.add(d);
	return hidden;
}

function* bfs(g: AiGraph): Generator<AiNode> {
	const byParent = groupBy(g.nodes, (n) => n.parent);
	const queue = [...(byParent.get(null) ?? []).slice(0, 1)];
	while (queue.length) {
		const n = queue.shift() as AiNode;
		yield n;
		queue.push(...(byParent.get(n.key) ?? []));
	}
}

function groupBy<T, K>(items: T[], key: (t: T) => K): Map<K, T[]> {
	const m = new Map<K, T[]>();
	for (const it of items) {
		const k = key(it);
		const list = m.get(k);
		if (list) list.push(it);
		else m.set(k, [it]);
	}
	return m;
}
