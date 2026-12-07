/**
 * Strata Links' built-in “Shape Face” avatar, reproduced so a person gets the SAME badge in
 * Strata Mind as in Strata Links. Adapted from Strata Links (Apache-2.0, © Sene-Kela); see NOTICE.
 */
function h32(s: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}
function rng(seed: number): () => number {
	let a = seed | 0;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
const BG = ["#e8f1ff", "#fdeee6", "#eaf7ef", "#f3ecff", "#fff6dc", "#e6f6f8", "#fde9f0"];
const FG = ["#0d99ff", "#f24822", "#14ae5c", "#9747ff", "#ffa629", "#1bb5b5", "#ff5c8a", "#3d5afe"];
const SHAPES = [
	'<circle r="40"/>',
	'<rect x="-38" y="-38" width="76" height="76" rx="22"/>',
	'<path d="M0-42C24-42 42-22 40 2 38 26 20 42-2 40-26 38-42 20-40-4-38-26-22-42 0-42Z"/>',
	'<path d="M0-44C18-24 38-8 38 12 38 30 22 42 0 42-22 42-38 30-38 12-38-8-18-24 0-44Z"/>',
	'<rect x="-44" y="-30" width="88" height="60" rx="30"/>',
];
const DIR = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]];
const f1 = (n: number): number => Math.round(n * 10) / 10;

export function shapeFaceSvg(seed: string): string {
	const r = rng(h32(seed));
	const pick = <T>(a: T[]): T => a[Math.floor(r() * a.length)];
	const bg = pick(BG);
	const fg = pick(FG);
	const shape = pick(SHAPES);
	const d = pick(DIR);
	const k = 10 + r() * 8;
	const cx = 50 + d[0] * k;
	const cy = 50 + d[1] * k;
	const rot = Math.round(r() * 50 - 25);
	const sc = f1(1.25 + r() * 0.25);
	const fx = f1(cx + (50 - cx) * 0.15);
	const fy = f1(cy + (50 - cy) * 0.15);
	const ev = Math.floor(r() * 4);
	const mv = Math.floor(r() * 4);
	const ink = "#1e1e1e";
	const ex = 8;
	let eyes: string;
	if (ev === 0) eyes = `<circle cx="${fx - ex}" cy="${fy - 3}" r="3.2"/><circle cx="${fx + ex}" cy="${fy - 3}" r="3.2"/>`;
	else if (ev === 1) eyes = `<ellipse cx="${fx - ex}" cy="${fy - 3}" rx="2.4" ry="4"/><ellipse cx="${fx + ex}" cy="${fy - 3}" rx="2.4" ry="4"/>`;
	else if (ev === 2) eyes = `<path d="M${fx - ex - 3.5} ${fy - 2}q3.5-4 7 0M${fx + ex - 3.5} ${fy - 2}q3.5-4 7 0" fill="none" stroke="${ink}" stroke-width="2.4" stroke-linecap="round"/>`;
	else eyes = `<circle cx="${fx - ex}" cy="${fy - 3}" r="4.2"/><circle cx="${fx + ex}" cy="${fy - 3}" r="4.2"/><circle cx="${f1(fx - ex + 1.3)}" cy="${f1(fy - 4.3)}" r="1.3" fill="#fff"/><circle cx="${f1(fx + ex + 1.3)}" cy="${f1(fy - 4.3)}" r="1.3" fill="#fff"/>`;
	let mouth: string;
	if (mv === 0) mouth = `<path d="M${fx - 5} ${fy + 6}q5 5 10 0" fill="none" stroke="${ink}" stroke-width="2.4" stroke-linecap="round"/>`;
	else if (mv === 1) mouth = `<path d="M${fx - 4} ${fy + 7}h8" stroke="${ink}" stroke-width="2.4" stroke-linecap="round"/>`;
	else if (mv === 2) mouth = `<circle cx="${fx}" cy="${f1(fy + 7)}" r="2.6"/>`;
	else mouth = `<path d="M${fx - 6} ${f1(fy + 5)}h12q-6 8-12 0Z"/>`;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${bg}"/><g transform="translate(${f1(cx)} ${f1(cy)}) rotate(${rot}) scale(${sc})" fill="${fg}">${shape}</g><g fill="${ink}">${eyes}${mouth}</g></svg>`;
}

const cache = new Map<string, string>();
export function avatarUri(seed: string): string {
	const key = seed || "?";
	let uri = cache.get(key);
	if (!uri) {
		uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(shapeFaceSvg(key))}`;
		if (cache.size > 2000) cache.clear();
		cache.set(key, uri);
	}
	return uri;
}
