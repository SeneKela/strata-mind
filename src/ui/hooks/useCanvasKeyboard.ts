import { useCallback, type Dispatch, type KeyboardEvent, type RefObject, type SetStateAction } from "react";
import { useReactFlow } from "@xyflow/react";
import type { LayoutDirection, MindMapFile, MindNode } from "../../model/types";
import { addChild, addSibling, navigate } from "../../model/ops";
import type { MindRFNode } from "../nodes/MindNode";
import type { MindStore } from "../store";

export interface KeyboardDeps {
	store: MindStore; dir: LayoutDirection; readOnly: boolean; selectedIds: string[]; hasSelectedEdge: boolean; hidden: Set<string>; root: MindNode | undefined; duration: number;
	searchRef: RefObject<HTMLInputElement>; setNodes: Dispatch<SetStateAction<MindRFNode[]>>; setEditingId: (id: string | null) => void; select: (id: string | null, center?: boolean) => void;
	addAndEdit: (res: { doc: MindMapFile; id: string }) => void; toggleCollapse: (id: string) => void; deleteSelection: () => void; escape: () => void;
}

export function useCanvasKeyboard(d: KeyboardDeps) {
	const rf = useReactFlow();
	return useCallback((e: KeyboardEvent<HTMLDivElement>) => {
		if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable='true'], .sm-pick")) return;
		const mod = e.metaKey || e.ctrlKey;
		const k = e.key;
		const one = d.selectedIds.length === 1 ? d.selectedIds[0] : null;
		const edit = !d.readOnly;
		let handled = true;
		if (k === "Escape") {
			d.escape();
			d.setEditingId(null);
			d.select(null);
		} else if (mod && k.toLowerCase() === "f") d.searchRef.current?.focus();
		else if (k === "!" || (e.shiftKey && k === "1")) void rf.fitView({ padding: 0.2, duration: d.duration });
		else if (k.startsWith("Arrow") && !mod) {
			if (one) {
				const next = navigate(d.store.doc, one, k as "ArrowUp", d.dir);
				if (next && !d.hidden.has(next)) d.select(next, true);
			} else if (d.root) d.select(d.root.id, true);
		} else if (edit && mod && k.toLowerCase() === "z") {
			if (e.shiftKey) d.store.redo();
			else d.store.undo();
		} else if (edit && mod && k.toLowerCase() === "y") d.store.redo();
		else if (edit && k === "Tab" && one) d.addAndEdit(addChild(d.store.doc, one, d.dir));
		else if (edit && k === "Enter" && one) d.addAndEdit(addSibling(d.store.doc, one, d.dir));
		else if (edit && k === "F2" && one) d.setEditingId(one);
		else if (edit && k === " " && one) d.toggleCollapse(one);
		else if (edit && (k === "Delete" || k === "Backspace") && (d.selectedIds.length || d.hasSelectedEdge)) d.deleteSelection();
		else if (mod && k.toLowerCase() === "a") d.setNodes((ns) => ns.map((n) => ({ ...n, selected: true })));
		else handled = false;
		if (handled) {
			e.preventDefault();
			e.stopPropagation();
		}
	}, [d, rf]);
}
