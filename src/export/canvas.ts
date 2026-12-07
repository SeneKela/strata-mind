/** JSON Canvas 1.0 export (https://jsoncanvas.org). Pure. */
import type { LayoutDirection, MindMapFile } from "../model/types";
import { hiddenIds } from "../model/graph";

export interface CanvasNode { id: string; type: "text"; text: string; x: number; y: number; width: number; height: number; color?: string }
export interface CanvasEdge { id: string; fromNode: string; toNode: string; fromSide: Side; toSide: Side; toEnd: "arrow"; label?: string; color?: string }
export interface JsonCanvas { nodes: CanvasNode[]; edges: CanvasEdge[] }
type Side = "top" | "right" | "bottom" | "left";

const PRESET: Record<string, string> = { "#f24822": "1", "#ffa629": "2", "#ffcd29": "3", "#14ae5c": "4", "#00b5ce": "5", "#9747ff": "6" };

/** `itemName`: Strata Links item names, so item nodes export as [[links]]. */
export function toCanvas(file: MindMapFile, dir: LayoutDirection, itemName: (id: string) => string | null = () => null): JsonCanvas {
	const hidden = hiddenIds(file.nodes);
	const nodes = file.nodes.filter((n) => !hidden.has(n.id));
	const ids = new Set(nodes.map((n) => n.id));
	const [fromSide, toSide]: [Side, Side] = dir === "TB" ? ["bottom", "top"] : ["right", "left"];
	return {
		nodes: nodes.map((n) => {
			const name = n.item ? itemName(n.item) : null;
			const title = name ? `**[[${name}${name !== n.label ? `|${n.label}` : ""}]]**` : `**${n.label}**`;
			const c: CanvasNode = { id: n.id, type: "text", text: n.summary ? `${title}\n\n${n.summary}` : title, x: Math.round(n.position.x), y: Math.round(n.position.y), width: Math.round(n.size.w), height: Math.round(n.size.h) };
			if (n.color) c.color = PRESET[n.color.toLowerCase()] ?? n.color;
			return c;
		}),
		edges: file.edges.filter((e) => ids.has(e.source) && ids.has(e.target)).map((e) => {
			const c: CanvasEdge = { id: e.id.replace(/[^A-Za-z0-9_-]/g, "_"), fromNode: e.source, toNode: e.target, fromSide, toSide, toEnd: "arrow" };
			if (e.label) c.label = e.label;
			if (e.kind === "cross") c.color = "5";
			return c;
		}),
	};
}
