/** People, projects and accounts are reliably linked — and present — in the map. */
import { describe, expect, it } from "vitest";
import { attachItems, Catalog, linkNodes, parseSLData, searchItems } from "../src/integrations/strataLinks";
import { resolveAnchors } from "../src/util/anchor";
import { noteBody, stripFrontmatter } from "../src/util/text";
import { updateNode } from "../src/model/ops";
import { parse, serialize } from "../src/model/fileFormat";
import type { AiGraph } from "../src/model/types";
import { fixture } from "./fixtures/mockOllama";
import { ai, generate } from "./helpers";

const catalog = new Catalog(parseSLData(JSON.parse(fixture("strata-links-data.json"))));
const ids = (...xs: string[]): Set<string> => new Set(xs);

describe("label matching follows Strata Links' rules", () => {
	it("full name, name without (Company), alias, project short name, unique first name", () => {
		expect(catalog.match("Nadia Kaci")?.id).toBe("i-nadia");
		expect(catalog.match("Claire Dubois")?.id).toBe("i-claire");
		expect(catalog.match("NK")?.id).toBe("i-nadia");
		expect(catalog.match("Atlas")?.id).toBe("i-atlas");
		expect(catalog.match("Nadia")?.id).toBe("i-nadia");
		expect(catalog.match("BNP Paribas")?.id).toBe("i-bnp");
	});
	it("tolerates what models write", () => {
		for (const l of ["Nadia Kaci (PM)", "Nadia Kaci — Product manager", "Nadia Kaci: PM", "M. Nadia Kaci", "Nadia K.", "@Nadia Kaci", "[[Nadia Kaci|Nadia]]", "nadia kaci", "Nadia Kaci PM"]) expect(catalog.match(l)?.id, l).toBe("i-nadia");
		expect(catalog.match("Client Orano")?.id).toBe("i-orano");
		expect(catalog.match("Projet Atlas")?.id).toBe("i-atlas");
	});
	it("uses the note to settle ambiguity, never guesses otherwise", () => {
		expect(catalog.match("Tom")).toBeNull();
		expect(catalog.match("Tom", ids("i-tom"))?.id).toBe("i-tom");
		expect(catalog.match("Kaci")).toBeNull();
		expect(catalog.match("Kaci", ids("i-nadia"))?.id).toBe("i-nadia");
		expect(catalog.match("Kick-off avec Nadia")).toBeNull();
		expect(catalog.match("Équipe")).toBeNull();
	});
	it("parses Strata Links data tolerantly", () => {
		expect(catalog.size).toBe(8);
		expect(catalog.counts()).toBe("4 people, 1 project, 2 accounts, 1 partner");
		expect(parseSLData(null).items).toEqual([]);
	});
});

const NOTE = `---
people: ["[[Tom Nicolaud]]"]
---
# Atlas

Kick-off avec Nadia et [[Tom Nicolaud|Tom]] chez Orano.

## Budget
Claire Dubois doit valider le budget en mars.

## Partenaires
Acme Data fournit les connecteurs.`;
const BODY = noteBody(NOTE);
const scope = catalog.mentioned(stripFrontmatter(NOTE), { people: ["[[Tom Nicolaud]]"] });

describe("the people of a note always appear in its map", () => {
	const model: AiGraph = ai([["r", "Atlas", null], ["k", "Kick-off", "r"], ["t", "Tom (data)", "k", "detail"], ["b", "Budget", "r"], ["v", "Validation en mars", "b", "action"], ["p", "Partenaires", "r"]]);
	const anchored: AiGraph = { ...model, nodes: resolveAnchors(model.nodes, BODY) };
	it("finds the note's items", () => {
		expect(scope.map((i) => i.id).sort()).toEqual(["i-acme", "i-atlas", "i-claire", "i-nadia", "i-orano", "i-tom"]);
	});
	it("links what the model wrote, keeps the role as summary", () => {
		const g = attachItems(anchored, catalog, scope, BODY, { ensure: false });
		expect(g.nodes.find((n) => n.key === "t")).toMatchObject({ item: "i-tom", label: "Tom Nicolaud", summary: "Data" });
		expect(g.nodes.find((n) => n.key === "r")!.item).toBe("i-atlas");
	});
	it("adds the ones the model left out, under the idea that mentions them", () => {
		const g = attachItems(anchored, catalog, scope, BODY, { ensure: true });
		const parentLabel = (item: string) => g.nodes.find((n) => n.key === g.nodes.find((x) => x.item === item)!.parent)!.label;
		expect(parentLabel("i-nadia")).toBe("Kick-off");
		expect(parentLabel("i-claire")).toBe("Validation en mars");
		expect(parentLabel("i-acme")).toBe("Partenaires");
		expect(g.nodes.filter((n) => n.item)).toHaveLength(6);
	});
	it("falls back to a group per table", () => {
		const g = attachItems(ai([["r", "Atlas", null]]), catalog, scope, BODY, { ensure: true });
		const people = g.nodes.find((n) => n.label === "People")!;
		expect(g.nodes.filter((n) => n.parent === people.key).map((n) => n.label).sort()).toEqual(["Claire Dubois", "Nadia Kaci", "Tom Nicolaud"]);
	});
});

describe("links are kept", () => {
	it("an item node keeps its identity when the model relabels or moves it", () => {
		const first = generate(null, attachItems(ai([["r", "Atlas", null], ["a", "Équipe", "r"], ["n", "Nadia Kaci", "a", "detail"]]), catalog, [], "", { ensure: false })).file;
		const nadia = first.nodes.find((n) => n.item === "i-nadia")!;
		const moved = updateNode(first, nadia.id, { position: { x: 900, y: 40 }, color: "#ff24bd" });
		const second = generate(moved, attachItems(ai([["r", "Atlas", null], ["s", "Sponsors", "r"], ["n", "Nadia (PM)", "s", "detail"]]), catalog, [], "", { ensure: false })).file;
		expect(second.nodes.find((n) => n.item === "i-nadia")).toMatchObject({ id: nadia.id, position: { x: 900, y: 40 }, color: "#ff24bd", stale: false });
	});
	it("sticky automatic links; manual choices untouched; round-trip", () => {
		let f = linkNodes(generate(null, ai([["r", "Atlas", null], ["n", "Nadia Kaci", "r"], ["t", "Tom", "r"]])).file, catalog, ids("i-nadia", "i-tom"));
		const n = f.nodes.find((x) => x.label === "Nadia Kaci")!;
		f = updateNode(f, n.id, { label: "Nadia — budget owner" }, true);
		expect(linkNodes(f, catalog).nodes.find((x) => x.id === n.id)!.item).toBe("i-nadia");
		const t = f.nodes.find((x) => x.label === "Tom")!;
		f = updateNode(f, t.id, { item: "i-tom2", itemManual: true });
		expect(linkNodes(f, catalog, ids("i-tom")).nodes.find((x) => x.id === t.id)!.item).toBe("i-tom2");
		expect(parse(serialize(f)).nodes.find((x) => x.id === t.id)).toMatchObject({ item: "i-tom2", itemManual: true });
	});
});

describe("picker search", () => {
	const all = catalog.grouped().flatMap((g) => g.items.map((i) => ({ id: i.id, name: i.name, aliases: i.aliases, type: i.type, meta: catalog.meta(i) })));
	const q = (s: string) => searchItems(all, s).map((i) => i.id);
	it("prefix, word start, initials, aliases, role", () => {
		expect(q("nad")[0]).toBe("i-nadia");
		expect(q("kaci")[0]).toBe("i-nadia");
		expect(q("nk")[0]).toBe("i-nadia");
		expect(q("tn")[0]).toBe("i-tom");
		expect(q("dub")[0]).toBe("i-claire");
		expect(q("data engineer")).toEqual(["i-tom"]);
		expect(q("zzz")).toEqual([]);
	});
});
