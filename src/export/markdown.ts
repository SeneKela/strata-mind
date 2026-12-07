/** Map → note (pure): the live preview widget block, the Markdown outline, and preview geometry. */
import { findRoot, isRoot, type LayoutDirection, type MindMapFile, type MindNode } from "../model/types";
import { childrenMap } from "../model/graph";

export const BLOCK_START = "%% strata-mind:start %%";
export const BLOCK_END = "%% strata-mind:end %%";
export const PREVIEW_LANG = "strata-mind";

function readingOrder(dir: LayoutDirection): (a: MindNode, b: MindNode) => number {
	return dir === "TB" ? (a, b) => a.position.x - b.position.x : dir === "radial" ? (a, b) => Math.atan2(a.position.y, a.position.x) - Math.atan2(b.position.y, b.position.x) : (a, b) => a.position.y - b.position.y;
}

const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();

export function toMarkdownOutline(doc: MindMapFile, itemName: (id: string) => string | null = () => null): string {
	const nodes = doc.nodes.filter((n) => !n.stale);
	const kids = childrenMap(nodes);
	const order = readingOrder(doc.settingsSnapshot.layout);
	const root = findRoot(nodes) ?? nodes.find((n) => n.parentId === null);
	if (!root) return "";
	const lines: string[] = [];
	const walk = (n: MindNode, depth: number): void => {
		const name = n.item ? itemName(n.item) : null;
		const label = name ? `[[${name}${name !== n.label ? `|${oneLine(n.label)}` : ""}]]` : oneLine(n.label);
		const summary = n.summary ? ` — ${oneLine(n.summary)}` : "";
		const item = n.type === "action" ? `[ ] ${label}${summary}` : n.type === "root" || n.type === "topic" ? `**${label}**${summary}` : `${label}${summary}`;
		lines.push(`${"  ".repeat(depth)}- ${item}`);
		for (const c of [...(kids.get(n.id) ?? [])].sort(order)) walk(c, depth + 1);
	};
	walk(root, 0);
	for (const d of nodes.filter((n) => n !== root && n.parentId === null)) walk(d, 0);
	return lines.join("\n");
}

export function buildNoteBlock(mapLinktext: string): string {
	return [BLOCK_START, "```" + PREVIEW_LANG, `map: ${mapLinktext}`, "```", BLOCK_END].join("\n");
}

export function hasWidget(text: string): boolean {
	return text.includes(BLOCK_START) || text.includes("```" + PREVIEW_LANG);
}

export function upsertBlock(text: string, block: string): { text: string; replaced: boolean } {
	let replaced = false;
	const out = text.replace(/%% strata-mind:start %%[\s\S]*?%% strata-mind:end %%/, () => {
		replaced = true;
		return block;
	});
	if (replaced) return { text: out, replaced };
	const base = text.replace(/\s*$/, "");
	return { text: `${base}${base ? "\n\n" : ""}${block}\n`, replaced: false };
}

export function removeBlock(text: string): string {
	return text.replace(/\n*%% strata-mind:start %%[\s\S]*?%% strata-mind:end %%\n?/, "\n").replace(/\n{3,}$/, "\n");
}

export function parsePreviewSource(source: string): string | null {
	const m = /^\s*map\s*:\s*(.+?)\s*$/m.exec(source);
	if (!m) return null;
	return m[1].replace(/^\[\[|\]\]$/g, "").split("|")[0].trim() || null;
}

export interface PreviewRect { id: string; x: number; y: number; w: number; h: number; label: string; color: string; root: boolean }
export interface PreviewEdge { d: string; cross: boolean }
export interface PreviewModel { width: number; height: number; rects: PreviewRect[]; edges: PreviewEdge[] }

export function previewModel(doc: MindMapFile, colorOf: (n: MindNode) => string, pad = 24): PreviewModel {
	const hiddenBy = new Set<string>();
	const kids = childrenMap(doc.nodes);
	const hide = (id: string): void => {
		for (const k of kids.get(id) ?? []) {
			if (hiddenBy.has(k.id)) continue;
			hiddenBy.add(k.id);
			hide(k.id);
		}
	};
	for (const n of doc.nodes) if (n.collapsed) hide(n.id);
	const vis = doc.nodes.filter((n) => !hiddenBy.has(n.id) && !n.stale && Number.isFinite(n.position.x));
	if (!vis.length) return { width: 0, height: 0, rects: [], edges: [] };
	const minX = Math.min(...vis.map((n) => n.position.x)) - pad;
	const minY = Math.min(...vis.map((n) => n.position.y)) - pad;
	const maxX = Math.max(...vis.map((n) => n.position.x + n.size.w)) + pad;
	const maxY = Math.max(...vis.map((n) => n.position.y + n.size.h)) + pad;
	const byId = new Map(vis.map((n) => [n.id, n]));
	const tb = doc.settingsSnapshot.layout === "TB";
	const edges: PreviewEdge[] = [];
	const r = (v: number): number => Math.round(v);
	for (const e of doc.edges) {
		const a = byId.get(e.source);
		const b = byId.get(e.target);
		if (!a || !b) continue;
		const [sx, sy, tx, ty] = tb
			? [a.position.x + a.size.w / 2 - minX, a.position.y + a.size.h - minY, b.position.x + b.size.w / 2 - minX, b.position.y - minY]
			: [a.position.x + a.size.w - minX, a.position.y + a.size.h / 2 - minY, b.position.x - minX, b.position.y + b.size.h / 2 - minY];
		const d = tb ? `M${r(sx)},${r(sy)} C${r(sx)},${r((sy + ty) / 2)} ${r(tx)},${r((sy + ty) / 2)} ${r(tx)},${r(ty)}` : `M${r(sx)},${r(sy)} C${r((sx + tx) / 2)},${r(sy)} ${r((sx + tx) / 2)},${r(ty)} ${r(tx)},${r(ty)}`;
		edges.push({ d, cross: e.kind === "cross" });
	}
	return {
		width: r(maxX - minX), height: r(maxY - minY), edges,
		rects: vis.map((n) => ({ id: n.id, x: r(n.position.x - minX), y: r(n.position.y - minY), w: r(n.size.w), h: r(n.size.h), label: n.label.length > 28 ? n.label.slice(0, 27) + "…" : n.label, color: colorOf(n), root: isRoot(n) })),
	};
}
