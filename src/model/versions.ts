/** Version history (pure). Snapshots live inside the .mindmap file, newest first. */
import type { MapVersion, MindMapFile } from "./types";
import { hash } from "../util/text";

export const DEFAULT_MAX_VERSIONS = 20;

export function contentHash(v: Pick<MapVersion, "title" | "nodes" | "edges">): string {
	const nodes = [...v.nodes].sort((a, b) => (a.id < b.id ? -1 : 1)).map((n) => [n.id, n.label, n.summary, n.type, n.parentId, Math.round(n.position.x), Math.round(n.position.y), n.color, n.collapsed, n.pinned, n.stale, n.item].join("\u0001"));
	return hash(`${v.title}\u0002${nodes.join("\u0002")}\u0003${v.edges.map((e) => e.id).sort().join(",")}`);
}

export function snapshot(doc: MindMapFile, label: string, reason: MapVersion["reason"], now = Date.now()): MapVersion {
	return {
		id: `v${now.toString(36)}${hash(`${now}${Math.random()}`).slice(0, 4)}`, at: now, label, reason, title: doc.title, layout: doc.settingsSnapshot.layout,
		nodes: doc.nodes.map((n) => ({ ...n, position: { ...n.position }, size: { ...n.size }, anchor: { ...n.anchor } })), edges: doc.edges.map((e) => ({ ...e })), dismissed: [...doc.dismissed],
	};
}

export function addVersion(doc: MindMapFile, v: MapVersion, max = DEFAULT_MAX_VERSIONS): MindMapFile {
	if (v.nodes.length === 0) return doc;
	const latest = doc.versions[0];
	if (latest && contentHash(latest) === contentHash(v)) {
		if (v.reason === "manual" && latest.reason !== "manual") return { ...doc, versions: [v, ...doc.versions.slice(1)].slice(0, max) };
		return doc;
	}
	return { ...doc, versions: [v, ...doc.versions].slice(0, Math.max(1, max)) };
}

export function hasUnsavedChanges(doc: MindMapFile): boolean {
	const latest = doc.versions[0];
	return doc.nodes.length > 0 && (!latest || contentHash(latest) !== contentHash({ title: doc.title, nodes: doc.nodes, edges: doc.edges }));
}

export function versionAsDoc(doc: MindMapFile, v: MapVersion): MindMapFile {
	return { ...doc, title: v.title, nodes: v.nodes.map((n) => ({ ...n, position: { ...n.position }, size: { ...n.size }, anchor: { ...n.anchor } })), edges: v.edges.map((e) => ({ ...e })), dismissed: [...v.dismissed], settingsSnapshot: { ...doc.settingsSnapshot, layout: v.layout } };
}

export function restoreVersion(doc: MindMapFile, v: MapVersion, max = DEFAULT_MAX_VERSIONS, now = Date.now()): MindMapFile {
	return versionAsDoc(addVersion(doc, snapshot(doc, "Before restore", "restore", now), max), v);
}

export function deleteVersion(doc: MindMapFile, id: string): MindMapFile {
	return { ...doc, versions: doc.versions.filter((v) => v.id !== id) };
}
