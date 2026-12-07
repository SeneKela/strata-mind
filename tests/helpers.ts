import type { AiGraph, AiNode, MindMapFile } from "../src/model/types";
import { emptyMap } from "../src/model/types";
import { mergeGraph, withTreeEdges } from "../src/model/graph";
import { placeNew } from "../src/layout/layout";
import { PersistentCache } from "../src/ai/cache";

export const snap = { model: "m", maxNodes: 40, maxDepth: 4, layout: "LR" as const };
export const memoryCache = (): PersistentCache => new PersistentCache(null, { maxEntries: 100, maxBytes: 1e7, flushDelayMs: 0 });

export function ai(nodes: [string, string, string | null, AiNode["type"]?][], cross: AiGraph["crossLinks"] = []): AiGraph {
	return { title: "T", nodes: nodes.map(([key, label, parent, type]) => ({ key, label, parent, summary: "", type: type ?? (parent ? "topic" : "root") })), crossLinks: cross };
}

export function generate(existing: MindMapFile | null, g: AiGraph, staleMode: "keep" | "delete" = "keep") {
	const res = mergeGraph(existing ?? emptyMap("note.md", snap), g, { staleMode });
	return { ...res, file: placeNew(withTreeEdges(res.file), "LR") };
}

export function randomTree(n: number, seed = 1): AiGraph {
	let s = seed;
	const rnd = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
	const nodes: [string, string, string | null, AiNode["type"]?][] = [["k0", "Root", null]];
	for (let i = 1; i < n; i++) nodes.push([`k${i}`, Array.from({ length: 1 + Math.floor(rnd() * 6) }, (_, j) => `w${i}x${j}`).join(" "), `k${Math.floor(rnd() * i)}`]);
	const g = ai(nodes);
	g.nodes.forEach((x, i) => (x.summary = i % 3 === 0 ? "A summary sentence that is long enough to wrap onto multiple lines in the card." : ""));
	return g;
}
