/** Shared domain types (pure). */

export const NODE_TYPES = ["root", "topic", "subtopic", "detail", "question", "action"] as const;
export type NodeType = (typeof NODE_TYPES)[number];

export type LayoutDirection = "LR" | "TB" | "radial";

export interface Anchor { heading?: string; quote?: string }
export interface XY { x: number; y: number }
export interface Size { w: number; h: number }

export interface MindNode {
	id: string;
	aiKey: string;
	label: string;
	summary: string;
	type: NodeType;
	parentId: string | null;
	anchor: Anchor;
	position: XY;
	size: Size;
	color: string | null;
	collapsed: boolean;
	pinned: boolean;
	userEdited: boolean;
	userCreated: boolean;
	/** Parent set by the user (detached or re-attached): regeneration never moves it. */
	userLinked: boolean;
	stale: boolean;
	/** Strata Links item this node stands for (person, project, account…), or null. */
	item: string | null;
	/** The item link was set or removed by the user: automatic matching leaves it alone. */
	itemManual: boolean;
}

export interface MindEdge { id: string; source: string; target: string; label: string | null; kind: "tree" | "cross"; userCreated: boolean }

export interface SettingsSnapshot { model: string; maxNodes: number; maxDepth: number; layout: LayoutDirection }
export interface Viewport { x: number; y: number; zoom: number }

export const FILE_VERSION = 1;

export interface MapVersion {
	id: string;
	at: number;
	label: string;
	reason: "auto" | "manual" | "restore";
	title: string;
	layout: LayoutDirection;
	nodes: MindNode[];
	edges: MindEdge[];
	dismissed: string[];
}

export interface MindMapFile {
	version: typeof FILE_VERSION;
	title: string;
	sourceNote: string;
	contentHash: string;
	settingsSnapshot: SettingsSnapshot;
	nodes: MindNode[];
	edges: MindEdge[];
	/** aiKeys of AI nodes (and `x:a|b` AI cross-links) the user deleted: never re-added by sync. */
	dismissed: string[];
	viewport: Viewport;
	versions: MapVersion[];
}

export interface AiNode {
	key: string;
	label: string;
	summary: string;
	type: NodeType;
	parent: string | null;
	sourceHeading?: string;
	sourceQuote?: string;
	/** Strata Links item resolved in code: gives the node a stable identity across regenerations. */
	item?: string;
}
export interface AiCrossLink { from: string; to: string; label?: string }
export interface AiGraph { title: string; nodes: AiNode[]; crossLinks: AiCrossLink[] }

export function isRoot(n: MindNode): boolean {
	return n.parentId === null && !n.userCreated && !n.userLinked;
}

export function findRoot(nodes: MindNode[]): MindNode | undefined {
	return nodes.find(isRoot);
}

export function emptyMap(sourceNote: string, snapshot: SettingsSnapshot): MindMapFile {
	return { version: FILE_VERSION, title: "", sourceNote, contentHash: "", settingsSnapshot: snapshot, nodes: [], edges: [], dismissed: [], viewport: { x: 0, y: 0, zoom: 1 }, versions: [] };
}
