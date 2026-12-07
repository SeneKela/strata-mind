/** Tidy-tree layout (pure, deterministic). Detached branches are laid out as islands. */
import { findRoot, type LayoutDirection, type MindMapFile, type MindNode, type XY } from "../model/types";
import { childrenMap, hiddenIds } from "../model/graph";

export const GAP_MAIN = 120;
export const GAP_CROSS = 40;

interface Rect { x: number; y: number; w: number; h: number }

export function layoutTree(nodes: MindNode[], dir: LayoutDirection): Map<string, XY> {
	const hidden = hiddenIds(nodes);
	const visible = nodes.filter((n) => !hidden.has(n.id));
	const kids = childrenMap(visible);
	const root = findRoot(visible) ?? visible.find((n) => n.parentId === null) ?? visible[0];
	const out = new Map<string, XY>();
	if (!root) return out;
	const ids = new Set(visible.map((n) => n.id));
	const roots = [root, ...visible.filter((n) => n !== root && (n.parentId === null || !ids.has(n.parentId)))];
	if (dir === "radial") {
		radial(root, kids, out);
		let y = Math.max(0, ...[...out.entries()].map(([id, p]) => p.y + (visible.find((n) => n.id === id)?.size.h ?? 0))) + GAP_MAIN;
		for (const r of roots.slice(1)) {
			const sub = layoutTree(subtree(visible, r.id), "LR");
			const h = Math.max(...[...sub.entries()].map(([id, p]) => p.y + (visible.find((n) => n.id === id)?.size.h ?? 0)));
			for (const [id, p] of sub) out.set(id, { x: p.x, y: p.y + y });
			y += h + GAP_MAIN;
		}
		return out;
	}
	const lr = dir === "LR";
	const main = (n: MindNode): number => (lr ? n.size.w : n.size.h);
	const cross = (n: MindNode): number => (lr ? n.size.h : n.size.w);
	const mainGap = lr ? GAP_MAIN : GAP_MAIN * 0.75;
	const depthMax = new Map<number, number>();
	const extent = new Map<string, number>();
	const measure = (n: MindNode, d: number): number => {
		depthMax.set(d, Math.max(depthMax.get(d) ?? 0, main(n)));
		const ch = kids.get(n.id) ?? [];
		const sum = ch.reduce((acc, c) => acc + measure(c, d + 1), 0) + Math.max(0, ch.length - 1) * GAP_CROSS;
		const e = Math.max(cross(n), sum);
		extent.set(n.id, e);
		return e;
	};
	const offsets: number[] = [];
	const mainAt = (d: number): number => {
		if (offsets[d] !== undefined) return offsets[d];
		offsets[d] = d === 0 ? 0 : mainAt(d - 1) + (depthMax.get(d - 1) ?? 0) + mainGap;
		return offsets[d];
	};
	const place = (n: MindNode, d: number, start: number): void => {
		const e = extent.get(n.id) ?? cross(n);
		const c = start + e / 2 - cross(n) / 2;
		out.set(n.id, lr ? { x: mainAt(d), y: c } : { x: c, y: mainAt(d) });
		const ch = kids.get(n.id) ?? [];
		const sum = ch.reduce((acc, k) => acc + (extent.get(k.id) ?? 0), 0) + Math.max(0, ch.length - 1) * GAP_CROSS;
		let cursor = start + (e - sum) / 2;
		for (const k of ch) {
			place(k, d + 1, cursor);
			cursor += (extent.get(k.id) ?? 0) + GAP_CROSS;
		}
	};
	let start = 0;
	for (const r of roots) {
		measure(r, 0);
		place(r, 0, start);
		start += (extent.get(r.id) ?? 0) + GAP_CROSS * 3;
	}
	return out;
}

function subtree(nodes: MindNode[], rootId: string): MindNode[] {
	const kids = childrenMap(nodes);
	const out: MindNode[] = [];
	const stack: MindNode[] = nodes.filter((n) => n.id === rootId).map((n) => ({ ...n, parentId: null, userLinked: false, userCreated: false }));
	while (stack.length) {
		const n = stack.pop() as MindNode;
		out.push(n);
		stack.push(...(kids.get(n.id) ?? []));
	}
	return out;
}

function radial(root: MindNode, kids: Map<string | null, MindNode[]>, out: Map<string, XY>): void {
	const leaves = new Map<string, number>();
	const countLeaves = (n: MindNode): number => {
		const ch = kids.get(n.id) ?? [];
		const c = ch.length ? ch.reduce((a, k) => a + countLeaves(k), 0) : 1;
		leaves.set(n.id, c);
		return c;
	};
	countLeaves(root);
	const all: { n: MindNode; d: number; angle: number }[] = [];
	const assign = (n: MindNode, d: number, a0: number, a1: number): void => {
		all.push({ n, d, angle: (a0 + a1) / 2 });
		let a = a0;
		for (const k of kids.get(n.id) ?? []) {
			const span = ((a1 - a0) * (leaves.get(k.id) ?? 1)) / (leaves.get(n.id) ?? 1);
			assign(k, d + 1, a, a + span);
			a += span;
		}
	};
	assign(root, 0, 0, Math.PI * 2);
	const diag = (n: MindNode): number => Math.hypot(n.size.w, n.size.h);
	const step = Math.max(...all.map((e) => diag(e.n))) + 24;
	const depthCount = Math.max(...all.map((e) => e.d));
	const radius: number[] = [0];
	for (let d = 1; d <= depthCount; d++) {
		const ring = all.filter((e) => e.d === d).sort((a, b) => a.angle - b.angle);
		let need = radius[d - 1] + step;
		for (let i = 0; i < ring.length && ring.length > 1; i++) {
			const a = ring[i];
			const b = ring[(i + 1) % ring.length];
			let dt = b.angle - a.angle;
			if (dt <= 0) dt += Math.PI * 2;
			const dist = (diag(a.n) + diag(b.n)) / 2 + 16;
			need = Math.max(need, dist / (2 * Math.sin(Math.min(Math.PI / 2, dt / 2))));
		}
		radius[d] = need;
	}
	for (const { n, d, angle } of all) out.set(n.id, { x: Math.cos(angle) * radius[d] - n.size.w / 2, y: Math.sin(angle) * radius[d] - n.size.h / 2 });
}

export function relayout(file: MindMapFile, dir: LayoutDirection): MindMapFile {
	const pos = layoutTree(file.nodes, dir);
	const nodes = file.nodes.map((n) => (n.pinned || !pos.has(n.id) ? n : { ...n, position: pos.get(n.id) as XY }));
	const fixed = new Set(nodes.filter((n) => n.pinned).map((n) => n.id));
	return { ...file, nodes: resolveCollisions(nodes, fixed, dir) };
}

export function placeNew(file: MindMapFile, dir: LayoutDirection): MindMapFile {
	const isNew = (n: MindNode): boolean => !Number.isFinite(n.position.x) || !Number.isFinite(n.position.y);
	const fresh = file.nodes.filter(isNew);
	if (fresh.length === 0) return file;
	if (fresh.length === file.nodes.length) return relayout(file, dir);
	const byId = new Map(file.nodes.map((n) => [n.id, { ...n, position: { ...n.position } }]));
	const placed: Rect[] = [...byId.values()].filter((n) => !isNew(n)).map(rect);
	const kids = childrenMap([...byId.values()]);
	const queue = [...byId.values()].filter((n) => isNew(n) && (!n.parentId || !isNew(byId.get(n.parentId) ?? n)));
	const visit: MindNode[] = [];
	const seen = new Set<string>();
	while (queue.length) {
		const n = queue.shift() as MindNode;
		if (seen.has(n.id)) continue;
		seen.add(n.id);
		visit.push(n);
		for (const k of kids.get(n.id) ?? []) if (isNew(k)) queue.push(k);
	}
	for (const n of byId.values()) if (isNew(n) && !seen.has(n.id)) visit.push(n);
	for (const n of visit) {
		const p = n.parentId ? byId.get(n.parentId) : undefined;
		let x = 0;
		let y = 0;
		if (p && !isNew(p)) {
			if (dir === "TB") {
				x = p.position.x;
				y = p.position.y + p.size.h + GAP_MAIN * 0.75;
			} else if (dir === "radial") {
				const gp = p.parentId ? byId.get(p.parentId) : undefined;
				const ang = gp ? Math.atan2(p.position.y - gp.position.y, p.position.x - gp.position.x) : 0;
				x = p.position.x + Math.cos(ang) * (p.size.w + GAP_MAIN);
				y = p.position.y + Math.sin(ang) * (p.size.h + GAP_MAIN);
			} else {
				x = p.position.x + p.size.w + GAP_MAIN;
				y = p.position.y;
			}
		}
		const r = pushFree({ x, y, w: n.size.w, h: n.size.h }, placed, dir);
		n.position = { x: r.x, y: r.y };
		placed.push(r);
	}
	return { ...file, nodes: file.nodes.map((n) => byId.get(n.id) as MindNode) };
}

export function resolveCollisions(nodes: MindNode[], fixed: Set<string>, dir: LayoutDirection): MindNode[] {
	const placed: Rect[] = nodes.filter((n) => fixed.has(n.id)).map(rect);
	if (placed.length === 0) return nodes;
	return nodes.map((n) => {
		if (fixed.has(n.id)) return n;
		const r = pushFree(rect(n), placed, dir);
		placed.push(r);
		return r.x === n.position.x && r.y === n.position.y ? n : { ...n, position: { x: r.x, y: r.y } };
	});
}

function pushFree(r: Rect, placed: Rect[], dir: LayoutDirection): Rect {
	const out = { ...r };
	for (let guard = 0; guard < 1000; guard++) {
		const hit = placed.find((p) => overlaps(out, p, GAP_CROSS / 2));
		if (!hit) break;
		if (dir === "TB") out.x = hit.x + hit.w + GAP_CROSS;
		else out.y = hit.y + hit.h + GAP_CROSS;
	}
	return out;
}

function rect(n: MindNode): Rect {
	return { x: n.position.x, y: n.position.y, w: n.size.w, h: n.size.h };
}

export function overlaps(a: Rect, b: Rect, margin = 0): boolean {
	return a.x < b.x + b.w + margin && b.x < a.x + a.w + margin && a.y < b.y + b.h + margin && b.y < a.y + a.h + margin;
}

export function findOverlap(nodes: MindNode[]): [string, string] | null {
	const hidden = hiddenIds(nodes);
	const vis = nodes.filter((n) => !hidden.has(n.id));
	for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) if (overlaps(rect(vis[i]), rect(vis[j]))) return [vis[i].id, vis[j].id];
	return null;
}
