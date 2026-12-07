import { describe, expect, it, vi } from "vitest";
import type { TFile } from "obsidian";
import { checkOutline, parseAiOutput, parsePartialOutline, outlineJsonSchema } from "../src/ai/schema";
import { callWithRepair, extractGraph, outputBudget, type ExtractOptions } from "../src/ai/extractor";
import { generateSummary, parseSummary } from "../src/ai/summary";
import { PersistentCache } from "../src/ai/cache";
import { aiKeyFor, estimateSize, mergeGraph, ROOT_AI_KEY } from "../src/model/graph";
import { addChild, connect, deleteEdge, deleteNodes, isDetached, updateNode } from "../src/model/ops";
import { findOverlap, relayout } from "../src/layout/layout";
import { MindMapParseError, parse, serialize } from "../src/model/fileFormat";
import { addVersion, restoreVersion, snapshot } from "../src/model/versions";
import { buildNoteBlock, removeBlock, upsertBlock } from "../src/export/markdown";
import { toCanvas } from "../src/export/canvas";
import { findAnchorLine, parseHeadings, resolveAnchors } from "../src/util/anchor";
import { bodyHash, noteBody } from "../src/util/text";
import { OllamaClient } from "../src/ollama/client";
import { BASE_CONTEXT } from "../src/ollama/contextSize";
import { RunToken } from "../src/ollama/errors";
import type { FetchLike } from "../src/ollama/stream";
import { SyncManager } from "../src/sync/syncManager";
import { shapeFaceSvg } from "../src/integrations/avatar";
import type { LayoutDirection } from "../src/model/types";
import { fixture, MemoryStorage, MockOllama } from "./fixtures/mockOllama";
import { ai, generate, memoryCache, randomTree } from "./helpers";

const L = { maxNodes: 40, maxDepth: 4 };
const O: ExtractOptions = { ...L, language: "auto", chunkSize: 4000, systemPromptOverride: "" };

describe("model contract & extraction (no runtime schema library)", () => {
	it("outline → tree; lean schema; streaming partials only grow", () => {
		const r = parseAiOutput(fixture("ollama-outline.json"), L);
		expect(r.ok && r.graph.nodes).toHaveLength(6);
		expect(JSON.stringify(outlineJsonSchema(3))).not.toMatch(/\$ref|heading|quote/);
		const full = fixture("ollama-outline.json");
		let prev = 0;
		for (let i = 1; i <= full.length; i++) {
			const n = parsePartialOutline(full.slice(0, i), L)?.nodes.length ?? 0;
			expect(n).toBeGreaterThanOrEqual(prev);
			prev = n;
		}
	});
	it("validation errors are precise enough for the repair prompt", () => {
		const bad = checkOutline({ title: 3, outline: [{ depth: -1, label: "" }, { depth: 1.5, label: "x", type: "nope" }], links: [{ from: 1 }] });
		expect(bad.ok).toBe(false);
		if (bad.ok) return;
		expect(bad.errors).toEqual(expect.arrayContaining(["title: Expected string", "outline.0.depth: Expected an integer ≥ 0", "outline.0.label: String must contain at least 1 character(s)", "outline.1.depth: Expected an integer ≥ 0", "links.0: Expected { from, to }"]));
		expect(checkOutline({ title: "t", outline: [] }).ok).toBe(false);
		expect(parseAiOutput("not json", L).ok).toBe(false);
		// legacy nodes/parent format and nested trees are still accepted
		expect(parseAiOutput(JSON.stringify({ title: "A", nodes: [{ key: "r", label: "A", type: "root", parent: null }, { key: "b", label: "B", type: "idea", parent: "r" }] }), L).ok).toBe(true);
		expect(parseAiOutput(JSON.stringify({ title: "A", root: { label: "A", children: [{ label: "B", children: [{ label: "C" }] }] } }), L).ok).toBe(true);
	});
	it("repairs, salvages cut-off answers in one call, caches", async () => {
		const mock = new MockOllama([fixture("ollama-malformed.txt"), fixture("ollama-outline.json")]);
		expect((await extractGraph(mock, "x", "Atlas", O, new RunToken())).nodes[0].label).toBe("Projet Atlas");
		expect(mock.calls[1].at(-1)!.content).toContain("Your output was invalid");
		const full = fixture("ollama-outline.json");
		const cut = new MockOllama([full.slice(0, full.indexOf('"Recruter') + 4)]);
		expect((await callWithRepair(cut, [{ role: "user", content: "n" }], O, new RunToken())).graph.nodes).toHaveLength(4);
		expect(cut.calls).toHaveLength(1);
		expect(outputBudget(40)).toBeGreaterThanOrEqual(2700);
		const cache = memoryCache();
		const m2 = new MockOllama([fixture("ollama-outline.json")]);
		await extractGraph(m2, "a", "T", { ...O, cache }, new RunToken());
		await extractGraph(m2, "a", "T", { ...O, cache }, new RunToken());
		expect(m2.calls).toHaveLength(1);
	});
	it("persistent cache survives a restart (debounced window timers)", async () => {
		vi.useFakeTimers();
		const disk = new MemoryStorage();
		const c1 = new PersistentCache(disk, { maxEntries: 10, maxBytes: 1e6, flushDelayMs: 50 });
		const g = parseAiOutput(fixture("ollama-outline.json"), L);
		if (!g.ok) throw new Error("fixture");
		c1.set("k", g.graph);
		expect(disk.data).toBeNull();
		await vi.advanceTimersByTimeAsync(60);
		expect(disk.data).not.toBeNull();
		const c2 = new PersistentCache(disk, { maxEntries: 10, maxBytes: 1e6, flushDelayMs: 50 });
		await c2.load();
		expect(c2.get("k")?.title).toBe("Projet Atlas");
		vi.useRealTimers();
	});
});

describe("Ollama client", () => {
	const enc = new TextEncoder();
	it("think:false; base context; plain-text summary fallback", async () => {
		const bodies: Record<string, unknown>[] = [];
		const fetchFn: FetchLike = async (_u, init) => {
			const b = JSON.parse(init.body) as Record<string, unknown>;
			bodies.push(b);
			const content = b.format ? '{"summary":""}' : "Texte brut.";
			const text = JSON.stringify({ message: { content } }) + "\n" + JSON.stringify({ done: true }) + "\n";
			return { ok: true, status: 200, body: new ReadableStream({ start(c) { c.enqueue(enc.encode(text)); c.close(); } }), text: async () => "" };
		};
		const client = new OllamaClient(() => ({ baseUrl: "x", model: "m", temperature: 0, seed: 1, timeoutSec: 5, keepAlive: "1m" }), fetchFn);
		expect(await generateSummary(client, { label: "L", path: [], source: "s", noteTitle: "N", language: "auto" }, new RunToken(), () => undefined)).toBe("Texte brut.");
		expect(bodies[0].think).toBe(false);
		expect((bodies[0].options as { num_ctx: number }).num_ctx).toBe(BASE_CONTEXT);
		expect(parseSummary('```json\n{"summary":"A."}\n```')).toBe("A.");
	});
});

describe("maps", () => {
	const v1 = ai([["r", "Atlas", null], ["a", "Goals", "r"], ["b", "Team", "r"], ["c", "Hire", "b", "action"]], [{ from: "c", to: "a" }]);
	it("stable ids, manual work kept, stale, deletion remembered", () => {
		const first = generate(null, v1).file;
		expect(aiKeyFor("x", null)).toBe(ROOT_AI_KEY);
		const team = first.nodes.find((n) => n.label === "Team")!;
		expect(generate(updateNode(first, team.id, { position: { x: 999, y: -50 }, pinned: true }), v1).file.nodes.find((n) => n.id === team.id)!.position).toEqual({ x: 999, y: -50 });
		const { doc, id } = addChild(first, team.id, "LR");
		const res = generate(doc, ai([["r", "Atlas", null], ["a", "Goals", "r"]]));
		expect(res.file.nodes.find((n) => n.id === id)!.userCreated).toBe(true);
		expect(res.file.nodes.find((n) => n.id === team.id)!.stale).toBe(true);
		expect(generate(deleteNodes(first, [team.id]), v1).file.nodes).toHaveLength(2);
		expect(mergeGraph(first, ai([["r", "Atlas", null]]), { staleMode: "delete", partial: true }).removed).toBe(0);
	});
	for (const dir of ["LR", "TB", "radial"] as LayoutDirection[]) it(`${dir} layout: no overlaps`, () => expect(findOverlap(relayout(generate(null, randomTree(45, 7)).file, dir).nodes)).toBeNull());
	it("connections, versions, file round-trip, canvas with [[links]]", () => {
		const f = generate(null, v1).file;
		const by = (l: string) => f.nodes.find((n) => n.label === l)!;
		const cut = deleteEdge(f, `t:${by("Atlas").id}>${by("Team").id}`);
		expect(isDetached(cut.nodes.find((n) => n.label === "Team")!)).toBe(true);
		expect(connect(cut, by("Goals").id, by("Team").id).nodes.find((n) => n.label === "Team")!.parentId).toBe(by("Goals").id);
		let v = addVersion(f, snapshot(f, "Original", "manual", 1));
		const orig = v.versions[0];
		v = updateNode(v, v.nodes[1].id, { label: "Changed" });
		expect(restoreVersion(v, orig).versions[0].label).toBe("Before restore");
		const text = serialize(v);
		expect(serialize(parse(text))).toBe(text);
		expect(() => parse("{ nope")).toThrow(MindMapParseError);
		const withItem = updateNode(f, by("Team").id, { item: "i-x" });
		expect(toCanvas(withItem, "LR", (i) => (i === "i-x" ? "Team Alpha" : null)).nodes.find((n) => n.id === by("Team").id)!.text).toBe("**[[Team Alpha|Team]]**");
		expect(estimateSize("Goals", "").h).toBe(50);
	});
});

describe("note integration", () => {
	it("widget, link-only edits and comments never change the hash", () => {
		const note = "---\na: 1\n---\n# Atlas\nKick-off avec Nadia.";
		expect(bodyHash(upsertBlock(note, buildNoteBlock("A.mindmap")).text)).toBe(bodyHash(note));
		expect(bodyHash("---\npeople: [x]\n---\n# Atlas\nKick-off avec [[Nadia Kaci|Nadia]].%% x %%")).toBe(bodyHash(note));
		expect(removeBlock(upsertBlock("# N\nB\n", buildNoteBlock("A.mindmap")).text)).toBe("# N\nB\n");
		expect(noteBody("See ![[d.png]] and [[F/Note#P|label]]")).toBe("See  and label");
	});
	it("click-to-source anchors without model help", () => {
		const NOTE = "# Atlas\n\n## Équipe\n- [ ] Recruter un data engineer en mars";
		const r = parseAiOutput(JSON.stringify({ title: "A", outline: [{ depth: 0, label: "Atlas" }, { depth: 1, label: "Recruter un data engineer" }] }), L);
		if (!r.ok) throw new Error("parse");
		const n = resolveAnchors(r.graph.nodes, NOTE)[1];
		const lines = NOTE.split("\n");
		expect(lines[findAnchorLine(lines, parseHeadings(lines), { heading: n.sourceHeading, quote: n.sourceQuote }) as number]).toMatch(/Recruter/);
	});
	it("auto-sync never restarts a running generation", () => {
		vi.useFakeTimers();
		const file = { path: "a.md" } as TFile;
		const syncIfChanged = vi.fn(async () => undefined);
		const m = new SyncManager({ isAutoSync: () => true, setAutoSyncFlag: async () => undefined, debounceMs: () => 10, syncIfChanged });
		const token = m.begin(file.path);
		m.schedule(file);
		vi.advanceTimersByTime(50);
		expect(token.cancelled).toBe(false);
		m.end(file.path, token);
		vi.advanceTimersByTime(1);
		expect(syncIfChanged).toHaveBeenCalledTimes(1);
		vi.useRealTimers();
	});
	it("avatars identical to Strata Links' own generator", async () => {
		const { fallbackAvatar } = (await import("./fixtures/sl-avatar-reference.js")) as { fallbackAvatar(seed: string): string };
		for (const seed of ["Nadia Kaci#a1b2c3", "Orano", "?", "Émilie", ...Array.from({ length: 100 }, (_, i) => `s${i}#${(i * 7919).toString(36)}`)]) expect(shapeFaceSvg(seed)).toBe(fallbackAvatar(seed));
	});
});
