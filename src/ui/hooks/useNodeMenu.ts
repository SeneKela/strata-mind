import { useCallback } from "react";
import { Menu, Notice } from "obsidian";
import type { LayoutDirection, MindMapFile, MindNode } from "../../model/types";
import { addChild, addSibling, deleteNodes, updateNode } from "../../model/ops";
import { TYPE_META } from "../theme";
import type { ViewHost } from "../host";

export interface NodeMenuDeps { host: ViewHost; dir: LayoutDirection; root: MindNode | undefined; kids: Map<string | null, MindNode[]>; commit: (doc: MindMapFile) => void; addAndEdit: (res: { doc: MindMapFile; id: string }) => void; setEditingId: (id: string | null) => void; toggleCollapse: (id: string) => void; linkItem: (id: string) => void }

export function useNodeMenu(d: NodeMenuDeps) {
	return useCallback((evt: MouseEvent, id: string) => {
		const n = d.host.store.doc.nodes.find((x) => x.id === id);
		if (!n) return;
		const isRoot = n.id === d.root?.id;
		const m = new Menu();
		m.addItem((i) => i.setSection("edit").setTitle("Edit").setIcon("pencil").onClick(() => d.setEditingId(id)));
		m.addItem((i) => i.setSection("edit").setTitle("Add child").setIcon("corner-down-right").onClick(() => d.addAndEdit(addChild(d.host.store.doc, id, d.dir))));
		if (!isRoot && n.parentId) m.addItem((i) => i.setSection("edit").setTitle("Add sibling").setIcon("plus").onClick(() => d.addAndEdit(addSibling(d.host.store.doc, id, d.dir))));
		if (!isRoot) for (const t of ["topic", "subtopic", "detail", "question", "action"] as const) m.addItem((i) => i.setSection("type").setTitle(`Type: ${TYPE_META[t].label}`).setIcon(TYPE_META[t].icon).setChecked(n.type === t).onClick(() => d.commit(updateNode(d.host.store.doc, id, { type: t }, true))));
		m.addItem((i) => i.setSection("state").setTitle(n.pinned ? "Unpin" : "Pin").setIcon("pin").onClick(() => d.commit(updateNode(d.host.store.doc, id, { pinned: !n.pinned }))));
		if (d.kids.get(id)?.length) m.addItem((i) => i.setSection("state").setTitle(n.collapsed ? "Expand" : "Collapse").setIcon("chevrons-down-up").onClick(() => d.toggleCollapse(id)));
		if (n.color) m.addItem((i) => i.setSection("state").setTitle("Reset color").setIcon("palette").onClick(() => d.commit(updateNode(d.host.store.doc, id, { color: null }))));
		const item = d.host.itemVisual(n.item);
		if (d.host.itemPicker()) m.addItem((i) => i.setSection("item").setTitle(item ? "Change linked item…" : "Link to a person, project, account…").setIcon("user-search").onClick(() => d.linkItem(id)));
		if (item && d.host.canRevealItem()) m.addItem((i) => i.setSection("item").setTitle(`Open “${item.name}” in Strata Links`).setIcon("table-2").onClick(() => d.host.revealItem(item.id)));
		if (!n.userCreated && d.host.sourceExists()) m.addItem((i) => i.setSection("ai").setTitle("Show in note").setIcon("file-search").onClick(() => d.host.revealSource(n.anchor, { label: n.label, summary: n.summary })));
		if (d.host.sourceExists())
			m.addItem((i) => i.setSection("ai").setTitle(n.summary ? "Rewrite summary with AI" : "Generate summary with AI").setIcon("text").onClick(() => {
				const r = d.host.summarize(id, () => undefined);
				const notice = new Notice(`Writing a summary for “${n.label}”…`, 0);
				r.done
					.then((text) => d.commit(updateNode(d.host.store.doc, id, { summary: text }, true)))
					.catch((e: unknown) => new Notice(e instanceof Error ? e.message : "Couldn't generate a summary.", 6000))
					.finally(() => notice.hide());
			}));
		if (d.host.sourceExists()) m.addItem((i) => i.setSection("ai").setTitle("Regenerate branch with AI").setIcon("sparkles").onClick(() => d.host.regenerateBranch(id)));
		if (!isRoot) m.addItem((i) => i.setSection("danger").setTitle("Delete").setIcon("trash-2").setWarning(true).onClick(() => d.commit(deleteNodes(d.host.store.doc, [id]))));
		m.showAtMouseEvent(evt);
	}, [d]);
}
