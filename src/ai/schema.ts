/**
 * LLM contract — the model returns DATA ONLY: a flat outline in reading order.
 *   { "title", "outline": [ { "depth", "label", "type", "summary"? } ], "links"?: [ { "from", "to", "label"? } ] }
 * Everything else (keys, parents, ids, anchors, item links, layout) is built here, deterministically.
 */
import { z } from "zod";
import { NODE_TYPES, type AiGraph, type AiNode, type NodeType } from "../model/types";
import { clampSentences, normalize, truncateWords } from "../util/text";

export const CONTRACT_VERSION = 5;

export const OutlineItemSchema = z.object({ depth: z.number().int().min(0), label: z.string().min(1), type: z.enum(NODE_TYPES).optional(), summary: z.string().optional(), heading: z.string().optional(), quote: z.string().optional() });
export const OutlineSchema = z.object({ title: z.string(), outline: z.array(OutlineItemSchema).min(1), links: z.array(z.object({ from: z.string(), to: z.string(), label: z.string().optional() })).optional() });
export type Outline = z.infer<typeof OutlineSchema>;

const LegacySchema = z.object({
	title: z.string(),
	nodes: z.array(z.object({ key: z.string().min(1), label: z.string().min(1), summary: z.string().optional(), type: z.enum(NODE_TYPES), parent: z.string().nullable(), sourceHeading: z.string().optional(), sourceQuote: z.string().optional() })).min(1),
	crossLinks: z.array(z.object({ from: z.string(), to: z.string(), label: z.string().optional() })).optional(),
});
type RawGraph = z.infer<typeof LegacySchema>;

export function outlineJsonSchema(maxDepth: number): Record<string, unknown> {
	return {
		type: "object",
		properties: {
			title: { type: "string" },
			outline: { type: "array", items: { type: "object", properties: { depth: { type: "integer", enum: Array.from({ length: maxDepth + 1 }, (_, i) => i) }, label: { type: "string" }, type: { type: "string", enum: [...NODE_TYPES] }, summary: { type: "string" } }, required: ["depth", "label", "type"] } },
			links: { type: "array", items: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, label: { type: "string" } }, required: ["from", "to"] } },
		},
		required: ["title", "outline"],
	};
}

const TYPE_ALIASES: Record<string, NodeType> = { main: "root", central: "root", idea: "topic", theme: "topic", section: "topic", sub: "subtopic", subtheme: "subtopic", point: "detail", fact: "detail", note: "detail", example: "detail", todo: "action", task: "action", step: "action", ask: "question", person: "detail", project: "detail", account: "detail" };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : typeof v === "number" ? String(v) : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : undefined);

function coerceType(v: unknown): NodeType | undefined {
	const t = str(v)?.toLowerCase().trim();
	if (!t) return undefined;
	return (NODE_TYPES as readonly string[]).includes(t) ? (t as NodeType) : (TYPE_ALIASES[t] ?? "detail");
}

export function coerceOutline(raw: unknown): unknown {
	if (!isRecord(raw)) return raw;
	let items: unknown[] = Array.isArray(raw.outline) ? raw.outline : Array.isArray(raw.items) ? raw.items : [];
	if (!items.length && (isRecord(raw.root) || Array.isArray(raw.children))) {
		const flat: Record<string, unknown>[] = [];
		const walk = (n: unknown, d: number): void => {
			if (!isRecord(n)) return;
			flat.push({ ...n, depth: d });
			if (Array.isArray(n.children)) for (const c of n.children) walk(c, d + 1);
		};
		if (isRecord(raw.root)) walk(raw.root, 0);
		else {
			flat.push({ label: str(raw.title) ?? "Note", depth: 0 });
			for (const c of raw.children as unknown[]) walk(c, 1);
		}
		items = flat;
	}
	const links = Array.isArray(raw.links) ? raw.links : Array.isArray(raw.crossLinks) ? raw.crossLinks : [];
	return {
		title: str(raw.title) ?? "",
		outline: items.filter(isRecord).map((n, i) => ({ depth: num(n.depth) ?? num(n.level) ?? num(n.d) ?? (i === 0 ? 0 : 1), label: str(n.label) ?? str(n.text) ?? str(n.title) ?? "", type: coerceType(n.type), summary: str(n.summary) || undefined, heading: str(n.heading) || str(n.sourceHeading) || undefined, quote: str(n.quote) || str(n.sourceQuote) || undefined })),
		links: links.filter(isRecord).map((l) => ({ from: str(l.from) ?? "", to: str(l.to) ?? "", label: str(l.label) || undefined })),
	};
}

function coerceLegacy(raw: Record<string, unknown>): unknown {
	const nodes = Array.isArray(raw.nodes) ? raw.nodes : [];
	const links = Array.isArray(raw.crossLinks) ? raw.crossLinks : Array.isArray(raw.edges) ? raw.edges : [];
	return {
		title: str(raw.title) ?? "",
		nodes: nodes.filter(isRecord).map((n) => ({ key: str(n.key) ?? str(n.id) ?? "", label: str(n.label) ?? str(n.title) ?? "", summary: str(n.summary) ?? undefined, type: coerceType(n.type) ?? "detail", parent: n.parent === undefined || n.parent === "" || n.parent === "null" ? null : (str(n.parent) ?? null), sourceHeading: str(n.sourceHeading) || undefined, sourceQuote: str(n.sourceQuote) || undefined })),
		crossLinks: links.filter(isRecord).map((l) => ({ from: str(l.from) ?? str(l.source) ?? "", to: str(l.to) ?? str(l.target) ?? "", label: str(l.label) || undefined })),
	};
}

const DEFAULT_BY_DEPTH: NodeType[] = ["root", "topic", "subtopic", "detail"];

export function outlineToGraph(o: Outline): RawGraph {
	const nodes: RawGraph["nodes"] = [];
	const stack: string[] = [];
	o.outline.forEach((it, i) => {
		const d = i === 0 ? 0 : Math.max(1, Math.min(it.depth, stack.length));
		const key = `o${i}`;
		const parent = d === 0 ? null : stack[d - 1];
		stack.length = d;
		stack[d] = key;
		const type: NodeType = d === 0 ? "root" : it.type && it.type !== "root" ? it.type : DEFAULT_BY_DEPTH[Math.min(d, 3)];
		nodes.push({ key, label: it.label, summary: it.summary, type, parent, sourceHeading: it.heading, sourceQuote: it.quote });
	});
	const byLabel = new Map<string, string>();
	for (const n of nodes) {
		const k = normalize(n.label);
		if (!byLabel.has(k)) byLabel.set(k, n.key);
	}
	const crossLinks = (o.links ?? []).flatMap((l) => {
		const from = byLabel.get(normalize(l.from));
		const to = byLabel.get(normalize(l.to));
		return from && to ? [{ from, to, label: l.label }] : [];
	});
	return { title: o.title, nodes, crossLinks };
}

export interface Limits { maxNodes: number; maxDepth: number }
export type ParseResult = { ok: true; graph: AiGraph } | { ok: false; errors: string[] };

export function extractJson(text: string): unknown {
	const trimmed = text.trim();
	try {
		return JSON.parse(trimmed);
	} catch {
		const start = trimmed.indexOf("{");
		const end = trimmed.lastIndexOf("}");
		if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
		throw new Error("No JSON object found in the model output.");
	}
}

export function parseAiOutput(text: string, limits: Limits): ParseResult {
	let raw: unknown;
	try {
		raw = extractJson(text);
	} catch (e) {
		return { ok: false, errors: [`Invalid JSON: ${(e as Error).message}`] };
	}
	let graph: RawGraph;
	if (isRecord(raw) && Array.isArray(raw.nodes) && !Array.isArray(raw.outline)) {
		const legacy = LegacySchema.safeParse(coerceLegacy(raw));
		if (!legacy.success) return { ok: false, errors: issues(legacy.error) };
		graph = legacy.data;
	} else {
		const parsed = OutlineSchema.safeParse(coerceOutline(raw));
		if (!parsed.success) return { ok: false, errors: issues(parsed.error) };
		graph = outlineToGraph(parsed.data);
	}
	const out = sanitize(graph, limits);
	if (out.nodes.length === 0) return { ok: false, errors: ["No usable items in `outline`."] };
	return { ok: true, graph: out };
}

function issues(e: z.ZodError): string[] {
	return e.issues.slice(0, 8).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
}

export function sanitize(g: RawGraph, limits: Limits): AiGraph {
	const seen = new Set<string>();
	const nodes: AiNode[] = [];
	for (const n of g.nodes) {
		const key = n.key.trim();
		const label = truncateWords(n.label.replace(/\s+/g, " "), 6);
		if (!key || !label || seen.has(key)) continue;
		seen.add(key);
		nodes.push({ key, label, summary: n.summary ? clampSentences(n.summary) : "", type: n.type, parent: n.parent && n.parent !== key ? n.parent : null, sourceHeading: n.sourceHeading?.replace(/^#+\s*/, "").trim() || undefined, sourceQuote: n.sourceQuote ? truncateWords(n.sourceQuote, 12) : undefined });
	}
	if (nodes.length === 0) return { title: g.title, nodes: [], crossLinks: [] };
	let root = nodes.find((n) => n.type === "root") ?? nodes.find((n) => n.parent === null);
	if (!root) {
		root = { key: "__root", label: truncateWords(g.title || "Note", 6), summary: "", type: "root", parent: null };
		nodes.unshift(root);
	}
	root.type = "root";
	root.parent = null;
	for (const n of nodes) {
		if (n === root) continue;
		if (n.type === "root") n.type = "topic";
		if (n.parent === null) n.parent = root.key;
	}
	const byKey = new Map(nodes.map((n) => [n.key, n]));
	const depth = new Map<string, number>([[root.key, 0]]);
	const resolve = (n: AiNode, trail: Set<string>): number => {
		const known = depth.get(n.key);
		if (known !== undefined) return known;
		if (trail.has(n.key) || n.parent === null) return -1;
		const parent = byKey.get(n.parent);
		if (!parent) return -1;
		trail.add(n.key);
		const pd = resolve(parent, trail);
		const d = pd < 0 ? -1 : pd + 1;
		depth.set(n.key, d);
		return d;
	};
	for (const n of nodes) resolve(n, new Set());
	const children = new Map<string, AiNode[]>();
	for (const n of nodes) {
		const d = depth.get(n.key) ?? -1;
		if (n === root || d < 0 || d > limits.maxDepth || n.parent === null) continue;
		const list = children.get(n.parent) ?? [];
		list.push(n);
		children.set(n.parent, list);
	}
	const kept: AiNode[] = [];
	const queue: AiNode[] = [root];
	while (queue.length && kept.length < limits.maxNodes) {
		const n = queue.shift() as AiNode;
		kept.push(n);
		queue.push(...(children.get(n.key) ?? []));
	}
	const keptKeys = new Set<string>();
	const alias = new Map<string, string>();
	const siblingSeen = new Map<string, string>();
	const final: AiNode[] = [];
	for (const n of kept) {
		const parent = n.parent === null ? null : (alias.get(n.parent) ?? n.parent);
		if (parent !== null && !keptKeys.has(parent)) continue;
		const sig = `${parent ?? ""}|${normalize(n.label)}`;
		const dup = siblingSeen.get(sig);
		if (dup && n !== root) {
			alias.set(n.key, dup);
			continue;
		}
		siblingSeen.set(sig, n.key);
		keptKeys.add(n.key);
		final.push({ ...n, parent });
	}
	const tree = new Set(final.filter((n) => n.parent).map((n) => pairKey(n.parent as string, n.key)));
	const linkSeen = new Set<string>();
	const crossLinks = (g.crossLinks ?? [])
		.map((l) => ({ from: alias.get(l.from) ?? l.from, to: alias.get(l.to) ?? l.to, label: l.label }))
		.filter((l) => {
			if (l.from === l.to || !keptKeys.has(l.from) || !keptKeys.has(l.to)) return false;
			const k = pairKey(l.from, l.to);
			if (tree.has(k) || linkSeen.has(k)) return false;
			linkSeen.add(k);
			return true;
		})
		.map((l) => ({ from: l.from, to: l.to, label: l.label ? truncateWords(l.label, 3) : undefined }));
	return { title: g.title.trim() || root.label, nodes: final, crossLinks };
}

function pairKey(a: string, b: string): string {
	return a < b ? `${a}::${b}` : `${b}::${a}`;
}

export function parsePartialOutline(text: string, limits: Limits): AiGraph | null {
	const key = text.indexOf('"outline"');
	if (key < 0) return null;
	const open = text.indexOf("[", key);
	if (open < 0) return null;
	const items: Outline["outline"] = [];
	let depth = 0;
	let inString = false;
	let escaped = false;
	let start = -1;
	for (let i = open + 1; i < text.length; i++) {
		const ch = text[i];
		if (inString) {
			if (escaped) escaped = false;
			else if (ch === "\\") escaped = true;
			else if (ch === '"') inString = false;
			continue;
		}
		if (ch === '"') inString = true;
		else if (ch === "{") {
			if (depth === 0) start = i;
			depth++;
		} else if (ch === "}") {
			depth--;
			if (depth === 0 && start >= 0) {
				try {
					const item = OutlineItemSchema.safeParse((coerceOutline({ outline: [JSON.parse(text.slice(start, i + 1))] }) as Outline).outline[0]);
					if (item.success) items.push(item.data);
				} catch {
					/* incomplete item */
				}
				start = -1;
			}
		} else if (ch === "]" && depth === 0) break;
	}
	if (!items.length) return null;
	const title = /"title"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(text)?.[1];
	let decoded = "";
	try {
		decoded = title ? (JSON.parse(`"${title}"`) as string) : "";
	} catch {
		decoded = "";
	}
	const graph = sanitize(outlineToGraph({ title: decoded, outline: items }), limits);
	return graph.nodes.length ? graph : null;
}
