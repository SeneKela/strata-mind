import { useCallback, useRef, type Dispatch, type SetStateAction } from "react";
import type { MindMapFile, MindNode } from "../../model/types";
import { setPositions } from "../../model/ops";
import type { MindRFNode } from "../nodes/MindNode";

type XY = { x: number; y: number };

/** Dragging a node moves its visible, unpinned subtree; Alt-drag moves the node alone. */
export function useSubtreeDrag(nodes: MindRFNode[], setNodes: Dispatch<SetStateAction<MindRFNode[]>>, kids: Map<string | null, MindNode[]>, hidden: Set<string>, getDoc: () => MindMapFile, commit: (doc: MindMapFile) => void) {
	const start = useRef<Map<string, XY>>(new Map());
	const followers = useRef<Set<string>>(new Set());
	const onNodeDragStart = useCallback((e: MouseEvent | TouchEvent, _n: MindRFNode, dragged: MindRFNode[]) => {
		start.current = new Map(nodes.map((n) => [n.id, { ...n.position }]));
		const f = new Set<string>();
		if (!("altKey" in e && e.altKey)) {
			const draggedIds = new Set(dragged.map((d) => d.id));
			const stack = dragged.map((d) => d.id);
			while (stack.length) {
				const id = stack.pop() as string;
				for (const k of kids.get(id) ?? []) {
					if (hidden.has(k.id) || draggedIds.has(k.id) || f.has(k.id)) continue;
					if (!k.pinned) f.add(k.id);
					stack.push(k.id);
				}
			}
		}
		followers.current = f;
	}, [nodes, kids, hidden]);
	const onNodeDrag = useCallback((_e: MouseEvent | TouchEvent, n: MindRFNode) => {
		const s0 = start.current.get(n.id);
		if (!s0 || followers.current.size === 0) return;
		const dx = n.position.x - s0.x;
		const dy = n.position.y - s0.y;
		setNodes((ns) => ns.map((x) => {
			if (!followers.current.has(x.id)) return x;
			const s = start.current.get(x.id) as XY;
			return { ...x, position: { x: s.x + dx, y: s.y + dy } };
		}));
	}, [setNodes]);
	const onNodeDragStop = useCallback((_e: MouseEvent | TouchEvent, _n: MindRFNode, dragged: MindRFNode[]) => {
		const pos = new Map<string, XY>();
		for (const d of dragged) pos.set(d.id, d.position);
		setNodes((ns) => {
			for (const x of ns) if (followers.current.has(x.id)) pos.set(x.id, x.position);
			return ns;
		});
		window.setTimeout(() => commit(setPositions(getDoc(), pos)), 0);
	}, [setNodes, getDoc, commit]);
	return { onNodeDragStart, onNodeDrag, onNodeDragStop };
}
