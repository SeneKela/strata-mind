/** Pure text helpers — no Obsidian imports (unit-testable). */

/** cyrb53: fast, deterministic 53-bit string hash → 14-char hex. */
export function hash(input: string, seed = 0): string {
	let h1 = 0xdeadbeef ^ seed;
	let h2 = 0x41c6ce57 ^ seed;
	for (let i = 0; i < input.length; i++) {
		const ch = input.charCodeAt(i);
		h1 = Math.imul(h1 ^ ch, 2654435761);
		h2 = Math.imul(h2 ^ ch, 1597334677);
	}
	h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
	h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
	const n = 4294967296 * (2097151 & h2) + (h1 >>> 0);
	return n.toString(16).padStart(14, "0");
}

/** Lowercase, strip accents/punctuation, collapse whitespace. */
export function normalize(text: string): string {
	return text
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s]/gu, " ")
		.replace(/\s+/g, " ")
		.trim();
}

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;

export function stripFrontmatter(text: string): string {
	return text.replace(FRONTMATTER, "");
}

const GENERATED = /\n?%% strata-mind:start %%[\s\S]*?%% strata-mind:end %%\n?/g;
const COMMENTS = /%%[\s\S]*?%%/g;
/** [[Target|Label]] → Label, [[Target#Heading]] → Target, [[Target]] → Target (embeds ![[…]] removed). */
const WIKILINK = /(!?)\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|([^\]\n]+))?\]\]/g;

/** Plain-text form of wiki links: what a reader sees. */
export function unlink(text: string): string {
	return text.replace(WIKILINK, (_m, embed: string, target: string, label?: string) => (embed ? "" : (label ?? target.split("/").pop() ?? target).trim()));
}

/** Targets of wiki links ([[Target|label]] → "Target"), embeds excluded. */
export function linkTargets(text: string): string[] {
	const out: string[] = [];
	for (const m of text.matchAll(WIKILINK)) if (!m[1]) out.push((m[2].split("/").pop() ?? m[2]).trim());
	return out;
}

/** What the model reads: no frontmatter, comments or inserted widget; links as plain names. */
export function noteBody(text: string): string {
	return unlink(stripFrontmatter(text).replace(GENERATED, "\n").replace(COMMENTS, ""));
}

/** Hash of what the model reads: frontmatter, comments, links and the widget never trigger a sync. */
export function bodyHash(text: string): string {
	return hash(noteBody(text).trim());
}

export function truncateWords(text: string, max: number): string {
	const words = text.trim().split(/\s+/).filter(Boolean);
	return words.length <= max ? words.join(" ") : words.slice(0, max).join(" ");
}

export function clampSentences(text: string, max = 2, maxChars = 280): string {
	const parts = text.trim().match(/[^.!?。！？]+[.!?。！？]*/g) ?? [text.trim()];
	let out = parts.slice(0, max).join("").trim();
	if (out.length > maxChars) out = out.slice(0, maxChars - 1).trimEnd() + "…";
	return out;
}
