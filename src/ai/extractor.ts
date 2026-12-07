/** Prompt building, chunking, structured output, validation, salvage, repair, caching and streaming partials. Pure. */
import type { AiGraph, AiNode } from "../model/types";
import { CONTRACT_VERSION, outlineJsonSchema, parseAiOutput, parsePartialOutline, sanitize, type Limits } from "./schema";
import type { ResultCache } from "./cache";
import { OllamaError, type RunToken } from "../ollama/errors";
import { hash } from "../util/text";

export const SALVAGE_MIN_NODES = 3;

export interface ChatMessage { role: "system" | "user" | "assistant"; content: string }
export interface ChatHints { maxOutputTokens: number; onDelta?: (text: string, count: number) => void }
export interface ChatTransport { chat(messages: ChatMessage[], format: Record<string, unknown> | null, token: RunToken, hints: ChatHints): Promise<string> }

export interface ExtractOptions extends Limits {
	language: string;
	chunkSize: number;
	systemPromptOverride: string;
	maxRepairs?: number;
	cache?: ResultCache;
	cacheSalt?: string;
	/** Strata Links items mentioned in the note, as prompt text. */
	knownItems?: string;
}

export interface Chunk { index: number; headings: string[]; text: string }

export const DEFAULT_SYSTEM_PROMPT = `You turn a Markdown note into a mind map outline.
- Root = the note's central subject. Group ideas: topic → subtopic → detail.
- Use "question" for open questions and "action" for tasks or next steps.
- Labels: short noun phrases, max 6 words. Summary: optional, one short sentence, only when it adds information.
- Use only information in the note. Never invent facts, names or numbers.`;

export function contractRules(o: ExtractOptions, rootLabel?: string): string {
	const lang = o.language === "auto" ? "the note's language" : o.language;
	const items = o.knownItems
		? `
- Every known person, project and account listed above that plays a role in the note gets its OWN item, labelled with its exact name only (e.g. "Nadia Kaci", not "Nadia" nor "Meeting with Nadia"). Put it under the idea it relates to; its role goes in the summary.`
		: "";
	return `
Return ONLY JSON: {"title","outline":[{"depth","label","type","summary"}],"links":[{"from","to","label"}]}
- outline lists the map in reading order, like an indented list. Item 1 is the root (depth 0${rootLabel ? `, label "${rootLabel}"` : ""}); every other item has depth 1–${o.maxDepth}, children right after their parent, never skipping a level.
- At most ${o.maxNodes} items.
- type: root, topic, subtopic, detail, question or action.
- links (optional, max 5): strong non-hierarchical relations between two labels from the outline; label max 3 words.${items}
- Write in ${lang}.`;
}

export function buildMessages(body: string, title: string, o: ExtractOptions, context?: string, rootLabel?: string): ChatMessage[] {
	const system = (o.systemPromptOverride.trim() || DEFAULT_SYSTEM_PROMPT) + "\n" + contractRules(o, rootLabel);
	const known = o.knownItems ? `Known in this vault:\n${o.knownItems}\n\n` : "";
	return [
		{ role: "system", content: system },
		{ role: "user", content: `${context ? context + "\n\n" : ""}${known}Note title: ${title}\n\n<note>\n${body}\n</note>` },
	];
}

export function outputBudget(maxNodes: number): number {
	return Math.min(8192, 256 + maxNodes * 64);
}

export function chunkNote(body: string, size: number): Chunk[] {
	const sections: { heading: string | null; text: string }[] = [];
	let cur: { heading: string | null; text: string } = { heading: null, text: "" };
	for (const line of body.split(/\r?\n/)) {
		const m = /^(#{1,6})\s+(.*)$/.exec(line);
		if (m) {
			if (cur.text.trim()) sections.push(cur);
			cur = { heading: m[2].trim(), text: line + "\n" };
		} else cur.text += line + "\n";
	}
	if (cur.text.trim()) sections.push(cur);
	const pieces: { heading: string | null; text: string }[] = [];
	for (const s of sections) {
		if (s.text.length <= size) {
			pieces.push(s);
			continue;
		}
		let buf = "";
		for (const para of s.text.split(/\n{2,}/)) {
			if (buf && buf.length + para.length + 2 > size) {
				pieces.push({ heading: s.heading, text: buf });
				buf = "";
			}
			if (para.length > size) for (let i = 0; i < para.length; i += size) pieces.push({ heading: s.heading, text: para.slice(i, i + size) });
			else buf += (buf ? "\n\n" : "") + para;
		}
		if (buf.trim()) pieces.push({ heading: s.heading, text: buf });
	}
	const chunks: Chunk[] = [];
	let acc: Chunk = { index: 0, headings: [], text: "" };
	for (const p of pieces) {
		if (acc.text && acc.text.length + p.text.length > size) {
			chunks.push(acc);
			acc = { index: chunks.length, headings: [], text: "" };
		}
		acc.text += p.text;
		if (p.heading && !acc.headings.includes(p.heading)) acc.headings.push(p.heading);
	}
	if (acc.text.trim()) chunks.push(acc);
	return chunks;
}

export function cacheKey(messages: ChatMessage[], o: ExtractOptions): string {
	return hash(`v${CONTRACT_VERSION}|${o.cacheSalt ?? ""}|${o.maxNodes}|${o.maxDepth}|${messages.map((m) => m.role + ":" + m.content).join("\n")}`);
}

export interface CallHooks { onToken?: (count: number) => void; onPartial?: (graph: AiGraph) => void }

export async function callWithRepair(t: ChatTransport, messages: ChatMessage[], o: ExtractOptions, token: RunToken, hooks: CallHooks = {}): Promise<{ graph: AiGraph; cached: boolean }> {
	const key = cacheKey(messages, o);
	const hit = o.cache?.get(key);
	if (hit) return { graph: hit, cached: true };
	const repairs = o.maxRepairs ?? 2;
	const format = outlineJsonSchema(o.maxDepth);
	let lastItems = 0;
	let shown = 0;
	const hints: ChatHints = {
		maxOutputTokens: outputBudget(o.maxNodes),
		onDelta: (text, count) => {
			hooks.onToken?.(count);
			if (!hooks.onPartial) return;
			const closed = (text.match(/}/g) ?? []).length;
			if (closed <= lastItems) return;
			lastItems = closed;
			const partial = parsePartialOutline(text, o);
			if (partial && partial.nodes.length > shown) {
				shown = partial.nodes.length;
				hooks.onPartial(partial);
			}
		},
	};
	const convo = [...messages];
	let lastErrors: string[] = [];
	for (let attempt = 0; attempt <= repairs; attempt++) {
		token.throwIfCancelled();
		lastItems = 0;
		const text = await t.chat(convo, format, token, hints);
		token.throwIfCancelled();
		const res = parseAiOutput(text, o);
		if (res.ok) {
			o.cache?.set(key, res.graph);
			return { graph: res.graph, cached: false };
		}
		const salvaged = parsePartialOutline(text, o);
		if (salvaged && salvaged.nodes.length >= SALVAGE_MIN_NODES) {
			o.cache?.set(key, salvaged);
			return { graph: salvaged, cached: false };
		}
		lastErrors = res.errors;
		convo.push({ role: "assistant", content: text.slice(0, 6000) }, { role: "user", content: `Your output was invalid:\n- ${res.errors.join("\n- ")}\nReturn the corrected JSON object only.` });
	}
	throw new OllamaError("invalid-output", "Invalid model output", lastErrors.join("; "));
}

export interface ExtractProgress { done: number; total: number; cached: number; tokens: number }

export async function extractGraph(t: ChatTransport, body: string, title: string, o: ExtractOptions, token: RunToken, onProgress: (p: ExtractProgress) => void = () => undefined, onPartial?: (graph: AiGraph) => void): Promise<AiGraph & { cachedCalls: number; totalCalls: number }> {
	if (body.length <= o.chunkSize) {
		onProgress({ done: 0, total: 1, cached: 0, tokens: 0 });
		const r = await callWithRepair(t, buildMessages(body, title, o), o, token, { onToken: (n) => onProgress({ done: 0, total: 1, cached: 0, tokens: n }), onPartial });
		onProgress({ done: 1, total: 1, cached: r.cached ? 1 : 0, tokens: 0 });
		return { ...r.graph, cachedCalls: r.cached ? 1 : 0, totalCalls: 1 };
	}
	const chunks = chunkNote(body, o.chunkSize);
	const per: ExtractOptions = { ...o, maxNodes: Math.max(6, Math.ceil(o.maxNodes / chunks.length) + 2), maxDepth: Math.max(1, o.maxDepth - 1) };
	const root: AiNode = { key: "root", label: title, summary: "", type: "root", parent: null };
	const nodes: AiNode[] = [root];
	const crossLinks: AiGraph["crossLinks"] = [];
	let cached = 0;
	for (const c of chunks) {
		onProgress({ done: c.index, total: chunks.length, cached, tokens: 0 });
		const ctx = `This is one part of the note “${title}”${c.headings.length ? ` (sections: ${c.headings.join(", ")})` : ""}. Map only this part; its root is this part's main subject.`;
		const p = (k: string): string => `c${c.index}_${k}`;
		const attach = (g: AiGraph): { nodes: AiNode[]; links: AiGraph["crossLinks"] } => ({
			nodes: g.nodes.map((n) => ({ ...n, key: p(n.key), parent: n.parent === null ? "root" : p(n.parent), type: n.parent === null ? "topic" : n.type })),
			links: g.crossLinks.map((l) => ({ ...l, from: p(l.from), to: p(l.to) })),
		});
		const r = await callWithRepair(t, buildMessages(c.text, title, per, ctx), per, token, {
			onToken: (n) => onProgress({ done: c.index, total: chunks.length, cached, tokens: n }),
			onPartial: onPartial && ((g) => onPartial(sanitize({ title, nodes: [...nodes, ...attach(g).nodes], crossLinks: [] }, o))),
		});
		if (r.cached) cached++;
		const a = attach(r.graph);
		nodes.push(...a.nodes);
		crossLinks.push(...a.links);
		onPartial?.(sanitize({ title, nodes, crossLinks }, o));
	}
	onProgress({ done: chunks.length, total: chunks.length, cached, tokens: 0 });
	return { ...sanitize({ title, nodes, crossLinks }, o), cachedCalls: cached, totalCalls: chunks.length };
}

export async function extractBranch(t: ChatTransport, section: string, title: string, nodeLabel: string, o: ExtractOptions, token: RunToken, hooks: CallHooks = {}): Promise<AiGraph> {
	const per: ExtractOptions = { ...o, maxNodes: Math.min(o.maxNodes, 16), maxDepth: Math.max(1, o.maxDepth - 1) };
	return (await callWithRepair(t, buildMessages(section, title, per, `Expand only the branch “${nodeLabel}” from this excerpt.`, nodeLabel), per, token, hooks)).graph;
}
