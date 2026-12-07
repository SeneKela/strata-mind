/** `.mindmap` serialization: stable key order, sorted, rounded, versioned; history last. */
import { FILE_VERSION, NODE_TYPES, type LayoutDirection, type MapVersion, type MindEdge, type MindMapFile, type MindNode, type NodeType, type SettingsSnapshot } from "./types";
import { estimateSize, ROOT_AI_KEY } from "./graph";

export class MindMapParseError extends Error {}

const r = (n: number): number => (Number.isFinite(n) ? Math.round(n) : 0);
const r2 = (n: number): number => (Number.isFinite(n) ? Math.round(n * 100) / 100 : 1);

function nodeOut(n: MindNode) {
	return {
		id: n.id, aiKey: n.aiKey, label: n.label, summary: n.summary, type: n.type, parentId: n.parentId,
		anchor: { heading: n.anchor.heading ?? null, quote: n.anchor.quote ?? null },
		position: { x: r(n.position.x), y: r(n.position.y) }, size: { w: r(n.size.w), h: r(n.size.h) },
		color: n.color, collapsed: n.collapsed, pinned: n.pinned, userEdited: n.userEdited, userCreated: n.userCreated, userLinked: n.userLinked, stale: n.stale,
		item: n.item, itemManual: n.itemManual,
	};
}
function edgeOut(e: MindEdge) {
	return { id: e.id, source: e.source, target: e.target, label: e.label, kind: e.kind, userCreated: e.userCreated };
}
const byId = <T extends { id: string }>(a: T, b: T): number => cmp(a.id, b.id);

export function serialize(f: MindMapFile): string {
	const s = f.settingsSnapshot;
	const out = {
		version: FILE_VERSION, title: f.title, sourceNote: f.sourceNote, contentHash: f.contentHash,
		settingsSnapshot: { model: s.model, maxNodes: s.maxNodes, maxDepth: s.maxDepth, layout: s.layout },
		nodes: [...f.nodes].sort(byId).map(nodeOut),
		edges: [...f.edges].sort(byId).map(edgeOut),
		dismissed: [...new Set(f.dismissed)].sort(),
		viewport: { x: r(f.viewport.x), y: r(f.viewport.y), zoom: r2(f.viewport.zoom) },
		versions: f.versions.map((v) => ({
			id: v.id, at: v.at, label: v.label, reason: v.reason, title: v.title, layout: v.layout,
			nodes: [...v.nodes].sort(byId).map(nodeOut), edges: [...v.edges].sort(byId).map(edgeOut), dismissed: [...new Set(v.dismissed)].sort(),
		})),
	};
	return JSON.stringify(out, null, 2) + "\n";
}

export function parse(text: string, fallbackSource = ""): MindMapFile {
	if (!text.trim()) return blank(fallbackSource);
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch (e) {
		throw new MindMapParseError(`Not valid JSON: ${(e as Error).message}`);
	}
	return validate(migrate(raw));
}

type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;
const MIGRATIONS: Record<number, Migration> = {
	0: (raw) => ({
		...raw, version: 1,
		nodes: arr(raw.nodes).map((n, i) => ({ ...n, aiKey: n.aiKey ?? (n.parentId == null && i === 0 ? ROOT_AI_KEY : n.id), position: n.position ?? { x: n.x ?? 0, y: n.y ?? 0 }, anchor: n.anchor ?? { heading: n.sourceHeading ?? null, quote: null } })),
		edges: arr(raw.edges).map((e) => ({ ...e, source: e.source ?? e.from, target: e.target ?? e.to, kind: e.kind ?? "tree", id: e.id ?? `t:${String(e.source ?? e.from)}>${String(e.target ?? e.to)}` })),
	}),
};

export function migrate(input: unknown): Record<string, unknown> {
	if (!isRecord(input)) throw new MindMapParseError("Root must be an object.");
	let raw = input;
	let v = typeof raw.version === "number" ? raw.version : 0;
	if (v > FILE_VERSION) throw new MindMapParseError(`File version ${v} is newer than this plugin supports (${FILE_VERSION}). Update Strata Mind.`);
	while (v < FILE_VERSION) {
		const step = MIGRATIONS[v];
		if (!step) throw new MindMapParseError(`No migration from version ${v}.`);
		raw = step(raw);
		v = typeof raw.version === "number" ? raw.version : FILE_VERSION;
	}
	return raw;
}

function validateNodes(list: unknown): MindNode[] {
	return arr(list).map((n, i) => {
		const id = s(n.id);
		if (!id) throw new MindMapParseError(`Node #${i} has no id.`);
		const label = s(n.label) ?? "";
		const summary = s(n.summary) ?? "";
		const pos = rec(n.position);
		const size = rec(n.size);
		const anchor = rec(n.anchor);
		const est = estimateSize(label, summary);
		return {
			id, aiKey: s(n.aiKey) ?? id, label, summary,
			type: (NODE_TYPES as readonly string[]).includes(String(n.type)) ? (n.type as NodeType) : "detail",
			parentId: s(n.parentId) ?? null,
			anchor: { heading: s(anchor.heading), quote: s(anchor.quote) },
			position: { x: num(pos.x, 0), y: num(pos.y, 0) }, size: { w: num(size.w, est.w), h: num(size.h, est.h) },
			color: s(n.color) ?? null,
			collapsed: n.collapsed === true, pinned: n.pinned === true, userEdited: n.userEdited === true, userCreated: n.userCreated === true,
			userLinked: n.userLinked === true, stale: n.stale === true,
			item: s(n.item) ?? null, itemManual: n.itemManual === true,
		};
	});
}

function validateEdges(list: unknown, nodes: MindNode[]): MindEdge[] {
	const ids = new Set(nodes.map((n) => n.id));
	return arr(list)
		.map((e) => ({ id: s(e.id) ?? "", source: s(e.source) ?? "", target: s(e.target) ?? "", label: s(e.label) ?? null, kind: e.kind === "cross" ? ("cross" as const) : ("tree" as const), userCreated: e.userCreated === true }))
		.filter((e) => e.id && ids.has(e.source) && ids.has(e.target));
}

const layoutOf = (v: unknown): LayoutDirection => (v === "TB" || v === "radial" ? v : "LR");
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((d): d is string => typeof d === "string") : []);

function validateVersions(list: unknown): MapVersion[] {
	const out: MapVersion[] = [];
	for (const v of arr(list)) {
		try {
			const nodes = validateNodes(v.nodes);
			if (!nodes.length) continue;
			out.push({ id: s(v.id) ?? `v${out.length}`, at: num(v.at, 0), label: s(v.label) ?? "Version", reason: v.reason === "manual" || v.reason === "restore" ? v.reason : "auto", title: s(v.title) ?? "", layout: layoutOf(v.layout), nodes, edges: validateEdges(v.edges, nodes), dismissed: strings(v.dismissed) });
		} catch {
			/* skip a broken history entry */
		}
	}
	return out;
}

function validate(raw: Record<string, unknown>): MindMapFile {
	if (!Array.isArray(raw.nodes)) throw new MindMapParseError("Missing `nodes` array.");
	const nodes = validateNodes(raw.nodes);
	const snap = rec(raw.settingsSnapshot);
	const vp = rec(raw.viewport);
	const settingsSnapshot: SettingsSnapshot = { model: s(snap.model) ?? "", maxNodes: num(snap.maxNodes, 40), maxDepth: num(snap.maxDepth, 4), layout: layoutOf(snap.layout) };
	return {
		version: FILE_VERSION, title: s(raw.title) ?? "", sourceNote: s(raw.sourceNote) ?? "", contentHash: s(raw.contentHash) ?? "",
		settingsSnapshot, nodes, edges: validateEdges(raw.edges, nodes), dismissed: strings(raw.dismissed),
		viewport: { x: num(vp.x, 0), y: num(vp.y, 0), zoom: num(vp.zoom, 1) }, versions: validateVersions(raw.versions),
	};
}

function blank(sourceNote: string): MindMapFile {
	return { version: FILE_VERSION, title: "", sourceNote, contentHash: "", settingsSnapshot: { model: "", maxNodes: 40, maxDepth: 4, layout: "LR" }, nodes: [], edges: [], dismissed: [], viewport: { x: 0, y: 0, zoom: 1 }, versions: [] };
}

function cmp(a: string, b: string): number { return a < b ? -1 : a > b ? 1 : 0; }
function isRecord(v: unknown): v is Record<string, unknown> { return typeof v === "object" && v !== null && !Array.isArray(v); }
function rec(v: unknown): Record<string, unknown> { return isRecord(v) ? v : {}; }
function arr(v: unknown): Record<string, unknown>[] { return Array.isArray(v) ? v.filter(isRecord) : []; }
function s(v: unknown): string | undefined { return typeof v === "string" && v !== "" ? v : undefined; }
function num(v: unknown, d: number): number { return typeof v === "number" && Number.isFinite(v) ? v : d; }
