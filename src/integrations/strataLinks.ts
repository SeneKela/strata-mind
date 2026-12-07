/**
 * Strata Links catalog (pure): the item tables of Strata Links 4.7 (`{ types, items }`),
 * with the same naming rules as its matcher (full name, name without “(Company)”, aliases,
 * project short name, capitalized first name) plus, within one note, last names and “Nadia K.”.
 */
import type { AiGraph, AiNode, MindMapFile, MindNode } from "../model/types";
import { linkTargets, normalize, unlink } from "../util/text";
import { anchorForLine, findAnchorLine, parseHeadings, sectionRange } from "../util/anchor";
import { avatarUri } from "./avatar";

export type SLDisplay = "badge" | "tag" | "monogram";
export interface SLField { id: string; label: string; type: string; ref?: string; multi?: boolean }
export interface SLType { id: string; name: string; singular: string; display: SLDisplay; property: string; color: string; firstNames: boolean; fields: SLField[] }
export interface SLItem { id: string; type: string; name: string; aliases: string[]; color: string; seed: string; short: string; photo: string; values: Record<string, unknown> }
export interface SLData { types: SLType[]; items: SLItem[] }

export const DEFAULT_SL_TYPES: SLType[] = [
	{ id: "person", name: "People", singular: "Person", display: "badge", property: "people", color: "#9747ff", firstNames: true, fields: [{ id: "role", label: "Role", type: "text" }, { id: "account", label: "Accounts", type: "ref", ref: "account", multi: true }] },
	{ id: "project", name: "Projects", singular: "Project", display: "tag", property: "projects", color: "#0d99ff", firstNames: false, fields: [{ id: "status", label: "Status", type: "select" }, { id: "account", label: "Account", type: "ref", ref: "account" }] },
	{ id: "account", name: "Accounts", singular: "Account", display: "monogram", property: "accounts", color: "#f24822", firstNames: false, fields: [] },
];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const isColor = (v: string): boolean => /^#[0-9a-f]{3,8}$/i.test(v) || /^(rgb|hsl)a?\(/i.test(v);

export function parseSLData(raw: unknown): SLData {
	const r = isRecord(raw) ? raw : {};
	const rawTypes: unknown[] = Array.isArray(r.types) && r.types.length ? r.types : DEFAULT_SL_TYPES;
	const types: SLType[] = rawTypes.filter(isRecord).flatMap((t): SLType[] => {
		const id = str(t.id);
		if (!id) return [];
		const display = t.display === "badge" || t.display === "tag" || t.display === "monogram" ? t.display : "tag";
		const fields: unknown[] = Array.isArray(t.fields) ? t.fields : [];
		return [{
			id, name: str(t.name) || id, singular: str(t.singular) || str(t.name) || id, display, property: str(t.property),
			color: isColor(str(t.color)) ? str(t.color) : "#8a8a8a", firstNames: t.firstNames === true,
			fields: fields.filter(isRecord).map((f) => ({ id: str(f.id), label: str(f.label) || str(f.id), type: str(f.type) || "text", ref: str(f.ref) || undefined, multi: f.multi === true })),
		}];
	});
	const typeIds = new Set(types.map((t) => t.id));
	const rawItems: unknown[] = Array.isArray(r.items) ? r.items : [];
	const items: SLItem[] = rawItems.filter(isRecord).flatMap((i): SLItem[] => {
		const id = str(i.id);
		const name = str(i.name).replace(/\s+/g, " ");
		const type = str(i.type);
		if (!id || !name || !typeIds.has(type)) return [];
		const aliases: unknown[] = Array.isArray(i.aliases) ? i.aliases : [];
		return [{ id, type, name, aliases: aliases.map(str).filter((a) => a.length >= 2), color: isColor(str(i.color)) ? str(i.color) : "", seed: str(i.seed) || name, short: str(i.short), photo: str(i.photo), values: isRecord(i.values) ? i.values : {} }];
	});
	return { types, items };
}

/** Strata Links' shortName: "NewCare — Parcours client" → "NewCare". */
export function shortName(name: string): string | null {
	const part = name.split(/\s+[—–-]\s+|:\s+|\s+\|\s+/)[0].trim();
	return part && part !== name && part.length >= 3 ? part : null;
}
/** Strata Links' firstName: capitalized first word (≥ 3 letters) of a multi-word name. */
export function firstName(name: string): string | null {
	const t = name.replace(/\s*\([^)]*\)\s*$/, "").trim().split(/\s+/);
	if (t.length < 2) return null;
	return t[0].length >= 3 && /^\p{Lu}/u.test(t[0]) ? t[0] : null;
}
function lastName(name: string): string | null {
	const t = name.replace(/\s*\([^)]*\)\s*$/, "").trim().split(/\s+/);
	return t.length >= 2 && t[t.length - 1].length >= 3 ? t[t.length - 1] : null;
}
const clean = (name: string): string => name.replace(/\s*\([^)]*\)\s*$/, "").trim();

export interface ItemVisual { id: string; name: string; display: SLDisplay; color: string; typeName: string; avatar?: string; initials?: string }

type Kind = "full" | "alias" | "short" | "first" | "last" | "initial";
interface Entry { kind: Kind; targets: string[] }
const STRENGTH: Record<Kind, number> = { full: 5, alias: 5, short: 4, first: 2, last: 2, initial: 1 };
const WEAK = new Set<Kind>(["first", "last", "initial"]);

const FILLER = new Set(("m mr mrs ms mme mlle dr pr prof monsieur madame mister miss with avec chez at for pour by par team equipe client customer account compte projet project " +
	"contact sponsor lead owner rencontre meeting reunion call appel point avec et and de du des the le la les").split(" "));

export class Catalog {
	readonly types: Map<string, SLType>;
	readonly items: Map<string, SLItem>;
	private entries = new Map<string, Entry>();

	constructor(readonly data: SLData) {
		this.types = new Map(data.types.map((t) => [t.id, t]));
		this.items = new Map(data.items.map((i) => [i.id, i]));
		const add = (name: string, kind: Kind, id: string): void => {
			const k = normalize(name);
			if (k.length < 2) return;
			const e = this.entries.get(k);
			if (!e) {
				this.entries.set(k, { kind, targets: [id] });
				return;
			}
			if (!e.targets.includes(id)) e.targets.push(id);
			if (STRENGTH[kind] > STRENGTH[e.kind]) e.kind = kind;
		};
		const shortCount = new Map<string, number>();
		for (const it of data.items) {
			const s = this.types.get(it.type)?.display === "tag" ? shortName(it.name) : null;
			if (s) shortCount.set(normalize(s), (shortCount.get(normalize(s)) ?? 0) + 1);
		}
		for (const it of data.items) {
			const t = this.types.get(it.type);
			if (!t) continue;
			add(it.name, "full", it.id);
			if (clean(it.name) !== it.name) add(clean(it.name), "full", it.id);
			for (const a of it.aliases) add(a, "alias", it.id);
			if (t.display === "tag") {
				const s = shortName(it.name);
				if (s && shortCount.get(normalize(s)) === 1) add(s, "short", it.id);
			}
			if (t.firstNames) {
				const f = firstName(it.name);
				if (f) add(f, "first", it.id);
				const l = lastName(it.name);
				if (l) add(l, "last", it.id);
				if (f && l) add(`${f} ${l[0]}`, "initial", it.id);
			}
		}
	}

	get size(): number { return this.items.size; }
	typeOf(it: SLItem): SLType | undefined { return this.types.get(it.type); }
	color(it: SLItem): string { return it.color || this.typeOf(it)?.color || "#8a8a8a"; }

	names(it: SLItem): string[] {
		const s = this.typeOf(it)?.display === "tag" ? shortName(it.name) : null;
		return [...new Set([it.name, clean(it.name), ...(s ? [s] : []), ...it.aliases])];
	}

	/** Name shown on nodes: a person/account without “(Company)”, a project's full name. */
	label(it: SLItem): string {
		return this.typeOf(it)?.display === "tag" ? it.name : clean(it.name);
	}

	initials(it: SLItem): string {
		if (it.short) return it.short.slice(0, 3);
		const w = clean(it.name).split(/\s+/).filter(Boolean);
		return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] ?? "?").slice(0, 2)).toUpperCase();
	}

	visual(id: string | null | undefined): ItemVisual | null {
		const it = id ? this.items.get(id) : undefined;
		if (!it) return null;
		const t = this.typeOf(it);
		const display = t?.display ?? "tag";
		return { id: it.id, name: it.name, display, color: this.color(it), typeName: t?.singular ?? "Item", avatar: display === "badge" ? it.photo || avatarUri(it.seed) : undefined, initials: display === "monogram" ? this.initials(it) : undefined };
	}

	private resolve(e: Entry | undefined, scope?: ReadonlySet<string>): SLItem | null {
		if (!e) return null;
		const pick = (ids: string[]): SLItem | null => (ids.length === 1 ? (this.items.get(ids[0]) ?? null) : null);
		const inScope = scope ? e.targets.filter((id) => scope.has(id)) : [];
		if (WEAK.has(e.kind)) return pick(inScope) ?? (e.kind !== "last" ? pick(e.targets) : null);
		return pick(e.targets) ?? pick(inScope);
	}

	/** The item a node label stands for, tolerating what models write. Never guesses between two items. */
	match(label: string, scope?: ReadonlySet<string>): SLItem | null {
		const raw = unlink(label).replace(/^@/, "").trim();
		const linked = linkTargets(label)[0];
		if (linked) {
			const viaLink = this.resolve(this.entries.get(normalize(linked)), scope);
			if (viaLink) return viaLink;
		}
		const head = raw.split(/\s+[—–-]\s+|:\s+|\s+\|\s+|,\s+/)[0];
		for (const v of [raw, clean(raw), head, clean(head)]) {
			const words = normalize(v).split(" ").filter(Boolean);
			const stripped = words.filter((w, i) => !(FILLER.has(w) && (i === 0 || i === words.length - 1)));
			for (const key of [words.join(" "), stripped.join(" ")]) {
				const hit = this.resolve(this.entries.get(key), scope);
				if (hit) return hit;
			}
		}
		const words = normalize(clean(raw)).split(" ").filter(Boolean);
		const content = words.filter((w) => !FILLER.has(w));
		if (!content.length) return null;
		const found = new Map<string, number>();
		for (let len = Math.min(5, words.length); len >= 1; len--) {
			for (let i = 0; i + len <= words.length; i++) {
				const it = this.resolve(this.entries.get(words.slice(i, i + len).join(" ")), scope);
				if (it) found.set(it.id, Math.max(found.get(it.id) ?? 0, len));
			}
		}
		if (found.size !== 1) return null;
		const [[id, covered]] = [...found];
		return covered / content.length >= 0.6 ? (this.items.get(id) ?? null) : null;
	}

	/** Items a note is about: names in its text, explicit [[links]], and its people/projects/accounts properties. */
	mentioned(text: string, frontmatter?: Record<string, unknown> | null): SLItem[] {
		const out = new Set<SLItem>();
		const add = (it: SLItem | null): void => {
			if (it) out.add(it);
		};
		for (const target of linkTargets(text)) add(this.resolve(this.entries.get(normalize(target))));
		if (frontmatter)
			for (const t of this.types.values()) {
				if (!t.property) continue;
				const v = frontmatter[t.property];
				const values: unknown[] = Array.isArray(v) ? v : v == null ? [] : [v];
				for (const raw of values) {
					const s = typeof raw === "string" ? raw : String(raw);
					add(this.resolve(this.entries.get(normalize((linkTargets(s)[0] ?? s).split("/").pop() ?? ""))));
				}
			}
		const scope = new Set([...out].map((i) => i.id));
		const words = normalize(unlink(text)).split(" ").filter(Boolean);
		for (let i = 0; i < words.length; i++)
			for (let len = Math.min(5, words.length - i); len >= 1; len--) {
				const e = this.entries.get(words.slice(i, i + len).join(" "));
				if (!e || e.kind === "last" || e.kind === "initial") continue;
				const it = this.resolve(e, scope);
				if (it) {
					out.add(it);
					i += len - 1;
					break;
				}
			}
		return [...out].sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
	}

	mentionLines(body: string, it: SLItem, scope?: ReadonlySet<string>): number[] {
		const out: number[] = [];
		body.split("\n").forEach((line, i) => {
			const words = normalize(line).split(" ").filter(Boolean);
			for (let a = 0; a < words.length; a++)
				for (let len = Math.min(5, words.length - a); len >= 1; len--)
					if (this.resolve(this.entries.get(words.slice(a, a + len).join(" ")), scope)?.id === it.id) {
						out.push(i);
						return;
					}
		});
		return out;
	}

	private values(it: SLItem, f: SLField): string[] {
		const v = it.values[f.id];
		const list: unknown[] = Array.isArray(v) ? v : v == null || v === "" ? [] : [v];
		return list.map((x) => (typeof x === "string" ? x : JSON.stringify(x)));
	}

	facts(it: SLItem): string {
		const t = this.typeOf(it);
		const parts = [`${it.name} — ${t?.singular ?? "Item"}`];
		for (const f of t?.fields ?? []) {
			const vals = this.values(it, f);
			if (!vals.length) continue;
			const shown = f.type === "ref" ? vals.map((id) => this.items.get(id)?.name).filter(Boolean) : vals;
			if (shown.length) parts.push(`${f.label}: ${shown.slice(0, 4).join(", ")}`);
		}
		return parts.join(" · ");
	}

	meta(it: SLItem): string {
		const t = this.typeOf(it);
		for (const f of t?.fields ?? []) {
			if (f.type === "ref") continue;
			const vals = this.values(it, f);
			if (vals.length) return vals.join(", ");
		}
		for (const f of t?.fields ?? []) {
			if (f.type !== "ref") continue;
			const names = this.values(it, f).map((id) => this.items.get(id)?.name).filter(Boolean);
			if (names.length) return names.slice(0, 2).join(", ");
		}
		return it.aliases.length ? `aka ${it.aliases.slice(0, 2).join(", ")}` : "";
	}

	promptText(items: SLItem[], max = 40): string {
		const groups = new Map<string, string[]>();
		for (const it of items.slice(0, max)) {
			const key = this.typeOf(it)?.name ?? "Items";
			const extra = it.aliases.length ? ` (also: ${it.aliases.slice(0, 3).join(", ")})` : "";
			groups.set(key, [...(groups.get(key) ?? []), `${this.label(it)}${extra}`]);
		}
		return [...groups].map(([name, list]) => `- ${name}: ${list.join("; ")}`).join("\n");
	}

	grouped(): { type: SLType; items: SLItem[] }[] {
		return [...this.types.values()].map((type) => ({ type, items: [...this.items.values()].filter((i) => i.type === type.id).sort((a, b) => a.name.localeCompare(b.name)) })).filter((g) => g.items.length);
	}

	counts(): string {
		return this.grouped().map((g) => `${g.items.length} ${g.items.length === 1 ? g.type.singular.toLowerCase() : g.type.name.toLowerCase()}`).join(", ");
	}
}

export interface AttachOptions { ensure: boolean; maxAdded?: number }

/** Item pass on the model's graph: link labels to items, add the note's items the model left out. */
export function attachItems(g: AiGraph, catalog: Catalog | null, scopeItems: SLItem[], body: string, opts: AttachOptions): AiGraph {
	if (!catalog || !g.nodes.length) return g;
	const scope = new Set(scopeItems.map((i) => i.id));
	const used = new Set<string>();
	const nodes: AiNode[] = g.nodes.map((n) => {
		if (n.parent === null && n.item === undefined) {
			const it = catalog.match(n.label, scope);
			if (it && catalog.names(it).some((x) => normalize(x) === normalize(n.label))) {
				used.add(it.id);
				return { ...n, item: it.id };
			}
			return n;
		}
		const it = catalog.match(n.label, scope);
		if (!it || used.has(it.id)) return n;
		used.add(it.id);
		const label = catalog.label(it);
		const role = normalize(n.label) !== normalize(label) ? roleFrom(n.label, it, catalog) : "";
		return { ...n, item: it.id, label, summary: n.summary || role };
	});
	if (!opts.ensure) return { ...g, nodes };

	const root = nodes.find((n) => n.parent === null);
	if (!root) return { ...g, nodes };
	const lines = body.split("\n");
	const headings = parseHeadings(lines);
	const lineOf = new Map<string, number>();
	for (const n of nodes) {
		if (!n.sourceHeading && !n.sourceQuote) continue;
		const l = findAnchorLine(lines, headings, { heading: n.sourceHeading, quote: n.sourceQuote });
		if (l !== null) lineOf.set(n.key, l);
	}
	const depth = new Map<string, number>();
	const byKey = new Map(nodes.map((n) => [n.key, n]));
	const depthOf = (n: AiNode): number => {
		const known = depth.get(n.key);
		if (known !== undefined) return known;
		const parent = n.parent ? byKey.get(n.parent) : undefined;
		const d = parent ? depthOf(parent) + 1 : 0;
		depth.set(n.key, d);
		return d;
	};
	const groups = new Map<string, AiNode>();
	const added: AiNode[] = [];
	for (const it of scopeItems) {
		if (used.has(it.id) || added.length >= (opts.maxAdded ?? 24)) continue;
		const at = catalog.mentionLines(body, it, scope)[0];
		let parent: AiNode | undefined;
		if (at !== undefined) {
			const host = (n: AiNode): boolean => !n.item || n === root;
			parent = nodes.filter((n) => host(n) && lineOf.get(n.key) === at).sort((a, b) => depthOf(b) - depthOf(a))[0];
			if (!parent) {
				const [s, e] = sectionRange(lines, headings, at);
				parent = nodes.filter((n) => host(n) && n !== root && (lineOf.get(n.key) ?? -1) >= s && (lineOf.get(n.key) ?? -1) < e && (lineOf.get(n.key) ?? -1) <= at).sort((a, b) => (lineOf.get(b.key) ?? 0) - (lineOf.get(a.key) ?? 0) || depthOf(b) - depthOf(a))[0];
			}
		}
		if (!parent) {
			const t = catalog.typeOf(it);
			const gname = t?.name ?? "Items";
			parent = groups.get(it.type) ?? nodes.find((n) => n.parent === root.key && !n.item && [normalize(gname), normalize(t?.singular ?? "")].includes(normalize(n.label)));
			if (!parent) {
				parent = { key: `sl_group_${it.type}`, label: gname, summary: "", type: "topic", parent: root.key };
				added.push(parent);
			}
			groups.set(it.type, parent);
		}
		const anchor = at !== undefined ? anchorForLine(lines, headings, at, catalog.label(it)) : {};
		added.push({ key: `sl_${it.id}`, label: catalog.label(it), summary: "", type: "detail", parent: parent.key, item: it.id, sourceHeading: anchor.heading, sourceQuote: anchor.quote });
		used.add(it.id);
	}
	return { ...g, nodes: [...nodes, ...added] };
}

function roleFrom(label: string, it: SLItem, catalog: Catalog): string {
	const paren = /\(([^)]+)\)\s*$/.exec(label)?.[1];
	const after = label.split(/\s+[—–-]\s+|:\s+|,\s+/).slice(1).join(" — ").trim();
	const role = (after || paren || "").trim();
	return role && normalize(role) !== normalize(catalog.label(it)) ? role.charAt(0).toUpperCase() + role.slice(1) : "";
}

/** Keep map nodes linked to items (sticky automatic links; manual choices never touched). */
export function linkNodes(doc: MindMapFile, catalog: Catalog | null, scope?: ReadonlySet<string>): MindMapFile {
	if (!catalog) return doc;
	let changed = false;
	const taken = new Set(doc.nodes.flatMap((n) => (n.item && (n.itemManual || catalog.items.has(n.item)) ? [n.item] : [])));
	const nodes = doc.nodes.map((n): MindNode => {
		if (n.itemManual) return n;
		const m = catalog.match(n.label, scope);
		let next = n.item;
		if (n.item && catalog.items.has(n.item)) {
			if (m && m.id !== n.item && !taken.has(m.id) && normalize(n.label) === normalize(catalog.label(m))) next = m.id;
		} else if (n.item) next = m && !taken.has(m.id) ? m.id : null;
		else if (m && !taken.has(m.id)) next = m.id;
		if (next === n.item) return n;
		if (next) taken.add(next);
		changed = true;
		return { ...n, item: next };
	});
	return changed ? { ...doc, nodes } : doc;
}

export interface PickItem { id: string; name: string; aliases: string[]; type: string; meta: string }

/** Ranked search for the item picker: prefix > word start > initials > substring; names and aliases. */
export function searchItems<T extends PickItem>(items: T[], query: string): T[] {
	const q = normalize(query);
	if (!q) return items;
	const score = (it: T): number => {
		let best = 0;
		for (const [i, n] of [it.name, ...it.aliases].entries()) {
			const s = normalize(n);
			const pen = i === 0 ? 0 : 5;
			if (s === q) best = Math.max(best, 100 - pen);
			else if (s.startsWith(q)) best = Math.max(best, 80 - pen);
			else if (s.split(" ").some((w) => w.startsWith(q))) best = Math.max(best, 60 - pen);
			else if (s.split(" ").map((w) => w[0]).join("").startsWith(q.replace(/\s/g, ""))) best = Math.max(best, 45 - pen);
			else if (s.includes(q)) best = Math.max(best, 30 - pen);
		}
		if (!best && normalize(it.meta).includes(q)) best = 10;
		return best;
	};
	return items.map((it) => ({ it, s: score(it) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.it.name.localeCompare(b.it.name)).map((x) => x.it);
}
