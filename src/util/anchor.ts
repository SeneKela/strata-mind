/** Click-to-source anchors (pure): heading first, fuzzy quote fallback, plus deterministic anchoring by words. */
import type { Anchor } from "../model/types";
import { normalize } from "./text";

export interface HeadingRef { heading: string; level: number; line: number }

export function findAnchorLine(lines: string[], headings: HeadingRef[], anchor: Anchor): number | null {
	if (anchor.heading) {
		const target = normalize(anchor.heading);
		const exact = headings.find((h) => normalize(h.heading) === target);
		const loose = exact ?? headings.find((h) => normalize(h.heading).includes(target) || target.includes(normalize(h.heading)));
		if (loose) {
			if (!anchor.quote) return loose.line;
			const end = headings.find((h) => h.line > loose.line && h.level <= loose.level)?.line ?? lines.length;
			const q = findQuote(lines.slice(loose.line, end), anchor.quote);
			return q === null ? loose.line : loose.line + q;
		}
	}
	return anchor.quote ? findQuote(lines, anchor.quote) : null;
}

export function findQuote(lines: string[], quote: string): number | null {
	const words = normalize(quote).split(" ").filter((w) => w.length > 1);
	if (words.length === 0) return null;
	const score = (text: string): number => {
		const hay = " " + normalize(text) + " ";
		let hit = 0;
		for (const w of words) if (hay.includes(" " + w + " ")) hit++;
		return hit / words.length;
	};
	for (const windowed of [false, true]) {
		let best = -1;
		let bestScore = 0;
		for (let i = 0; i < lines.length; i++) {
			const s = score(windowed ? lines[i] + " " + (lines[i + 1] ?? "") : lines[i]);
			if (s > bestScore) {
				bestScore = s;
				best = i;
			}
		}
		if (bestScore >= 0.6) return best;
	}
	return null;
}

export function sectionText(lines: string[], headings: HeadingRef[], anchor: Anchor): string | null {
	const line = findAnchorLine(lines, headings, anchor);
	if (line === null) return null;
	const [start, end] = sectionRange(lines, headings, line);
	const noHeading = !headings.some((h) => h.line <= line);
	const text = lines.slice(noHeading ? Math.max(0, line - 2) : start, noHeading ? Math.min(lines.length, line + 20) : end).join("\n").trim();
	return text || null;
}

export function parseHeadings(lines: string[]): HeadingRef[] {
	const out: HeadingRef[] = [];
	let fence = false;
	lines.forEach((l, i) => {
		if (/^\s*(```|~~~)/.test(l)) fence = !fence;
		const m = fence ? null : /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
		if (m) out.push({ heading: m[2], level: m[1].length, line: i });
	});
	return out;
}

const STOP = new Set(
	("the and for with from that this into over under about your our are was were will have has not but its their them they you also than then " +
		"les des une un pour avec dans sur par que qui est sont aux du de la le et en au ce ces son sa ses nos vos leur plus pas mais ou donc").split(" "),
);

export function contentWords(text: string): string[] {
	return normalize(text).split(" ").filter((w) => w.length >= 3 && !STOP.has(w));
}

function sameWord(a: string, b: string): boolean {
	if (a === b) return true;
	const n = Math.min(a.length, b.length);
	return n >= 5 && a.slice(0, 5) === b.slice(0, 5) && Math.abs(a.length - b.length) <= 3;
}

function overlap(words: string[], hay: string[]): number {
	if (!words.length) return 0;
	let hit = 0;
	for (const w of words) if (hay.some((h) => sameWord(w, h))) hit++;
	return hit / words.length;
}

interface Line { i: number; words: string[]; heading: HeadingRef | null }

function indexLines(lines: string[], headings: HeadingRef[]): Line[] {
	const byLine = new Map(headings.map((h) => [h.line, h]));
	const out: Line[] = [];
	let fence = false;
	lines.forEach((l, i) => {
		if (/^\s*(```|~~~)/.test(l)) fence = !fence;
		if (fence || !l.trim() || /^%%/.test(l.trim())) return;
		out.push({ i, words: contentWords(l), heading: byLine.get(i) ?? null });
	});
	return out;
}

export function sectionRange(lines: string[], headings: HeadingRef[], line: number): [number, number] {
	const owner = [...headings].reverse().find((h) => h.line <= line);
	if (!owner) return [0, lines.length];
	const end = headings.find((h) => h.line > owner.line && h.level <= owner.level)?.line ?? lines.length;
	return [owner.line, end];
}

export function locate(lines: string[], headings: HeadingRef[], label: string, summary = "", prefer?: [number, number], index?: Line[]): number | null {
	const lw = contentWords(label);
	const sw = contentWords(summary).slice(0, 12);
	if (!lw.length && !sw.length) return null;
	let best: number | null = null;
	let bestScore = 0;
	for (const l of index ?? indexLines(lines, headings)) {
		const lo = overlap(lw, l.words);
		const so = overlap(sw, l.words);
		let score = lw.length ? lo * 0.7 + so * 0.3 : so;
		if (l.heading && lo >= 0.5) score += 0.25;
		if (prefer && l.i >= prefer[0] && l.i < prefer[1]) score += 0.1;
		if (score > bestScore + 1e-9) {
			bestScore = score;
			best = l.i;
		}
	}
	return bestScore >= 0.35 ? best : null;
}

function visibleText(line: string): string {
	return line.replace(/^\s*(#{1,6}\s+|>\s*|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/, "").replace(/\[\[([^\]|]+\|)?([^\]]+)\]\]/g, "$2").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`~=]/g, "").trim();
}

export function excerpt(line: string, near: string[]): string {
	const words = visibleText(line).split(/\s+/).filter(Boolean);
	if (words.length <= 10) return words.join(" ");
	const idx = words.findIndex((w) => near.some((n) => sameWord(contentWords(w)[0] ?? "", n)));
	const start = Math.max(0, Math.min(words.length - 10, (idx < 0 ? 0 : idx) - 3));
	return words.slice(start, start + 10).join(" ");
}

export function anchorForLine(lines: string[], headings: HeadingRef[], line: number, label: string): { heading?: string; quote?: string } {
	const h = headings.find((x) => x.line === line);
	if (h) return { heading: h.heading };
	const owner = [...headings].reverse().find((x) => x.line < line);
	return { heading: owner?.heading, quote: excerpt(lines[line], contentWords(label)) };
}

export interface Anchorable { key: string; parent: string | null; label: string; summary: string; sourceHeading?: string; sourceQuote?: string }

export function resolveAnchors<T extends Anchorable>(items: T[], body: string): T[] {
	const lines = body.split("\n");
	const headings = parseHeadings(lines);
	const index = indexLines(lines, headings);
	const lineOf = new Map<string, number>();
	const byParent = new Map<string | null, T[]>();
	for (const it of items) byParent.set(it.parent, [...(byParent.get(it.parent) ?? []), it]);
	const out = new Map<string, T>();
	const visit = (it: T): void => {
		let line: number | null = null;
		if (it.sourceHeading || it.sourceQuote) line = findAnchorLine(lines, headings, { heading: it.sourceHeading, quote: it.sourceQuote });
		const parentLine = it.parent ? lineOf.get(it.parent) : undefined;
		const prefer = parentLine !== undefined ? sectionRange(lines, headings, parentLine) : undefined;
		if (line === null) line = locate(lines, headings, it.label, it.summary, prefer, index);
		if (line === null) out.set(it.key, it);
		else {
			lineOf.set(it.key, line);
			const a = anchorForLine(lines, headings, line, it.label);
			out.set(it.key, { ...it, sourceHeading: a.heading, sourceQuote: a.quote });
		}
		for (const c of byParent.get(it.key) ?? []) visit(c);
	};
	for (const r of byParent.get(null) ?? []) visit(r);
	return items.map((it) => out.get(it.key) ?? it);
}
