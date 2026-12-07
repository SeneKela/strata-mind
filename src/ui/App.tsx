/** Mind map canvas: composes the projection, drag, keyboard, viewport and menu hooks. */
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from "react";
import { Menu } from "obsidian";
import { Background, BackgroundVariant, MiniMap, ReactFlow, ReactFlowProvider, useReactFlow, type Connection, type FinalConnectionState } from "@xyflow/react";
import { findRoot, type LayoutDirection, type MapVersion, type MindMapFile } from "../model/types";
import { childrenMap, hiddenIds } from "../model/graph";
import { addChild, connect, deleteEdge, deleteNodes, isDetached, keepStale, removeStale, updateNode } from "../model/ops";
import { addVersion, deleteVersion, hasUnsavedChanges, restoreVersion, snapshot, versionAsDoc } from "../model/versions";
import { relayout } from "../layout/layout";
import { normalize } from "../util/text";
import { MindNodeComponent, type MindRFNode } from "./nodes/MindNode";
import { MindEdgeComponent, type MindRFEdge } from "./edges/MindEdge";
import { Inspector } from "./Inspector";
import { History, formatWhen } from "./History";
import { Search, Toolbar, ZoomBar } from "./Toolbar";
import { Banners } from "./Banners";
import { EmptyState, ParseErrorState } from "./EmptyState";
import { MindContext, type MindCtx } from "./context";
import { cls, colorOf, prefersReducedMotion, TYPE_META } from "./theme";
import { useFlowProjection } from "./hooks/useFlowProjection";
import { useSubtreeDrag } from "./hooks/useSubtreeDrag";
import { useCanvasKeyboard } from "./hooks/useCanvasKeyboard";
import { useViewportSync } from "./hooks/useViewportSync";
import { useNodeMenu } from "./hooks/useNodeMenu";
import type { ViewHost } from "./host";

const nodeTypes = { mind: MindNodeComponent };
const edgeTypes = { mind: MindEdgeComponent };

export function App({ host }: { host: ViewHost }): ReactElement {
	return (
		<ReactFlowProvider>
			<Canvas host={host} />
		</ReactFlowProvider>
	);
}

function Canvas({ host }: { host: ViewHost }): ReactElement {
	const store = host.store;
	const st = useSyncExternalStore(store.subscribe, store.getSnapshot);
	const streaming = st.preview !== null;
	const doc = st.preview ?? st.doc;
	const settings = host.settings();
	const dir: LayoutDirection = doc.settingsSnapshot.layout;
	const rf = useReactFlow<MindRFNode, MindRFEdge>();
	const wrapRef = useRef<HTMLDivElement>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	const markerId = "sm-arrow-" + useId().replace(/[^a-zA-Z0-9]/g, "");
	const [editingId, setEditingId] = useState<string | null>(null);
	const [query, setQuery] = useState("");
	const [matchIdx, setMatchIdx] = useState(0);
	const [announce, setAnnounce] = useState("");
	const [inspectorOpen, setInspectorOpen] = useState(true);
	const [historyOpen, setHistoryOpen] = useState(false);
	const [viewing, setViewing] = useState<MapVersion | null>(null);
	const [pickRequest, setPickRequest] = useState(0);
	const reduced = wrapRef.current ? prefersReducedMotion(wrapRef.current.ownerDocument) : false;
	const duration = reduced ? 0 : 300;

	const hidden = useMemo(() => hiddenIds(doc.nodes), [doc.nodes]);
	const kids = useMemo(() => childrenMap(doc.nodes), [doc.nodes]);
	const root = useMemo(() => findRoot(doc.nodes) ?? doc.nodes[0], [doc.nodes]);
	const matches = useMemo(() => {
		const q = normalize(query);
		if (!q) return [] as string[];
		return doc.nodes.filter((n) => !hidden.has(n.id) && normalize(`${n.label} ${n.summary}`).includes(q)).map((n) => n.id);
	}, [query, doc.nodes, hidden]);
	const matchSet = useMemo(() => new Set(matches), [matches]);
	const itemVisual = useCallback((id: string | null) => host.itemVisual(id), [host]);
	const picker = useMemo(() => host.itemPicker(), [host, st.itemsRev]);

	const flow = useFlowProjection({ store, doc, hidden, kids, dir, query, matchSet, recent: st.recent, markerId, streaming, itemVisual, itemsRev: st.itemsRev });
	const { nodes, edges, setNodes, setEdges } = flow;
	const { onMoveEnd } = useViewportSync(store, st.loadSeq, doc.nodes.length, streaming && st.run.generating, duration);

	useEffect(() => {
		if (!st.recent.size || streaming) return;
		const t = window.setTimeout(() => store.clearRecent(), 900);
		return () => window.clearTimeout(t);
	}, [st.recent, store, streaming]);
	useEffect(() => {
		if (streaming) setEditingId(null);
	}, [streaming]);
	useEffect(() => {
		if (st.run.generating && viewing) setViewing(null);
	}, [st.run.generating, viewing]);

	const selectedIds = useMemo(() => nodes.filter((n) => n.selected).map((n) => n.id), [nodes]);
	const selectedEdge = useMemo(() => edges.find((e) => e.selected), [edges]);
	const single = !streaming && selectedIds.length === 1 ? doc.nodes.find((n) => n.id === selectedIds[0]) : undefined;
	const fit = useCallback(() => window.setTimeout(() => void rf.fitView({ padding: 0.2, duration }), 60), [rf, duration]);

	const select = useCallback((id: string | null, center = false) => {
		setNodes((ns) => ns.map((n) => (n.selected === (n.id === id) ? n : { ...n, selected: n.id === id })));
		setEdges((es) => es.map((e) => (e.selected ? { ...e, selected: false } : e)));
		const n = id ? doc.nodes.find((x) => x.id === id) : undefined;
		if (n) {
			setAnnounce(`${n.label}, ${host.itemVisual(n.item)?.typeName ?? TYPE_META[n.type].label}`);
			setInspectorOpen(true);
			if (center) void rf.setCenter(n.position.x + n.size.w / 2, n.position.y + n.size.h / 2, { zoom: rf.getZoom(), duration });
		}
		wrapRef.current?.focus({ preventScroll: true });
	}, [rf, doc, duration, setNodes, setEdges, host]);

	const commit = useCallback((next: MindMapFile) => store.commit(next), [store]);
	const getDoc = useCallback(() => store.doc, [store]);
	const maxVersions = settings.versionsToKeep;

	const viewVersion = useCallback((v: MapVersion | null): void => {
		if (st.run.generating) return;
		if (!v || v.id === viewing?.id) {
			setViewing(null);
			store.clearPreview();
		} else {
			setViewing(v);
			store.setPreview(versionAsDoc(store.doc, v), []);
		}
		fit();
	}, [st.run.generating, viewing, store, fit]);
	const restore = (v: MapVersion): void => {
		setViewing(null);
		store.clearPreview();
		store.commit(restoreVersion(store.doc, v, maxVersions));
		fit();
	};

	const ctx: MindCtx = useMemo(() => ({
		editingId,
		startEdit: (id) => {
			if (!streaming) setEditingId(id);
		},
		cancelEdit: () => {
			setEditingId(null);
			wrapRef.current?.focus({ preventScroll: true });
		},
		commitEdit: (id, label, summary) => {
			const n = store.doc.nodes.find((x) => x.id === id);
			setEditingId(null);
			if (n && (n.label !== label || n.summary !== summary)) {
				let next = updateNode(store.doc, id, { label, summary }, true);
				const m = !n.itemManual && n.label !== label ? host.matchItem(label) : null;
				if (m && m !== n.item) next = updateNode(next, id, { item: m });
				commit(next);
			}
			wrapRef.current?.focus({ preventScroll: true });
		},
		toggleCollapse: (id) => {
			const n = store.doc.nodes.find((x) => x.id === id);
			if (n && !streaming) commit(updateNode(store.doc, id, { collapsed: !n.collapsed }));
		},
		removeEdge: (id: string) => {
			if (streaming) return;
			commit(deleteEdge(store.doc, id));
			wrapRef.current?.focus({ preventScroll: true });
		},
		readOnly: streaming,
	}), [editingId, store, commit, streaming, host]);

	const addAndEdit = useCallback((res: { doc: MindMapFile; id: string }) => {
		if (!res.id) return;
		commit(res.doc);
		window.setTimeout(() => {
			select(res.id, true);
			setEditingId(res.id);
		}, 0);
	}, [commit, select]);

	const deleteSelection = useCallback(() => {
		if (selectedIds.length) commit(deleteNodes(store.doc, selectedIds));
		else if (selectedEdge) commit(deleteEdge(store.doc, selectedEdge.id));
	}, [selectedIds, selectedEdge, store, commit]);

	const drag = useSubtreeDrag(nodes, setNodes, kids, hidden, getDoc, commit);
	const openNodeMenu = useNodeMenu({ host, dir, root, kids, commit, addAndEdit, setEditingId, toggleCollapse: ctx.toggleCollapse, linkItem: (id) => { select(id); setPickRequest((n) => n + 1); } });
	const onKeyDown = useCanvasKeyboard({
		store, dir, readOnly: streaming, selectedIds, hasSelectedEdge: Boolean(selectedEdge), hidden, root, duration, searchRef,
		setNodes, setEditingId, select, addAndEdit, toggleCollapse: ctx.toggleCollapse, deleteSelection,
		escape: () => {
			if (viewing) viewVersion(null);
			else if (st.run.generating) host.cancel();
		},
	});

	const onConnect = useCallback((c: Connection) => commit(connect(store.doc, c.source, c.target)), [store, commit]);
	const onConnectEnd = useCallback((event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
		if (state.isValid || !state.fromNode) return;
		const pt = "changedTouches" in event ? event.changedTouches[0] : event;
		addAndEdit(addChild(store.doc, state.fromNode.id, dir, rf.screenToFlowPosition({ x: pt.clientX, y: pt.clientY })));
	}, [rf, store, dir, addAndEdit]);
	const onNodeClick = useCallback(() => setInspectorOpen(true), []);

	const onQuery = (q: string): void => {
		setQuery(q);
		setMatchIdx(0);
	};
	const onNextMatch = (back: boolean): void => {
		if (!matches.length) return;
		const i = (matchIdx + (back ? -1 : 1) + matches.length) % matches.length;
		const idx = query && matchIdx === 0 && !selectedIds.includes(matches[0]) ? 0 : i;
		setMatchIdx(idx);
		select(matches[idx], true);
	};
	const relayoutTo = (d: LayoutDirection): void => {
		commit(relayout({ ...store.doc, settingsSnapshot: { ...store.doc.settingsSnapshot, layout: d } }, d));
		fit();
	};

	const parseError = host.parseError();
	if (parseError) return <ParseErrorState error={parseError} raw={host.rawText()} preset={settings.stylePreset} />;
	const sourceExists = host.sourceExists();
	const run = st.run;

	return (
		<MindContext.Provider value={ctx}>
			<div ref={wrapRef} className={cls("sm-canvas", `is-${settings.stylePreset}`, `is-${dir}`, run.generating && "is-generating", streaming && "is-streaming")} tabIndex={0} role="application" aria-label={`Mind map ${doc.title || host.fileName()}. Arrow keys to move between nodes, Tab to add a child, Enter to add a sibling, F2 to edit.`} aria-busy={run.generating || undefined} onKeyDown={onKeyDown}>
				<svg className="sm-defs" aria-hidden="true">
					<defs>
						<marker id={markerId} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
							<path d="M 1.5 1.5 L 8.5 5 L 1.5 8.5" fill="none" stroke="var(--sm-edge-strong)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
						</marker>
					</defs>
				</svg>
				<div role="tree" aria-label="Mind map nodes" className="sm-flow">
					<ReactFlow<MindRFNode, MindRFEdge>
						nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
						onNodesChange={flow.onNodesChange} onEdgesChange={flow.onEdgesChange}
						onNodeDragStart={drag.onNodeDragStart} onNodeDrag={drag.onNodeDrag} onNodeDragStop={drag.onNodeDragStop}
						nodesDraggable={!streaming} nodesConnectable={!streaming} elementsSelectable={!streaming}
						onConnect={onConnect} onConnectEnd={onConnectEnd} onNodeClick={onNodeClick}
						onNodeDoubleClick={(_e, n) => {
							if (!streaming) setEditingId(n.id);
						}}
						onNodeContextMenu={(e, n) => {
							e.preventDefault();
							if (streaming) return;
							select(n.id);
							openNodeMenu(e.nativeEvent, n.id);
						}}
						onEdgeContextMenu={(e, edge) => {
							e.preventDefault();
							if (streaming) return;
							const m = new Menu();
							m.addItem((i) => i.setTitle(edge.data?.kind === "cross" ? "Remove connection" : "Disconnect branch").setIcon("unlink").setWarning(true).onClick(() => ctx.removeEdge(edge.id)));
							m.showAtMouseEvent(e.nativeEvent);
						}}
						onPaneClick={() => setEditingId(null)} onMoveEnd={onMoveEnd} defaultViewport={st.doc.viewport}
						minZoom={0.2} maxZoom={2} deleteKeyCode={null} selectionKeyCode="Shift" multiSelectionKeyCode={["Shift", "Meta", "Control"]}
						zoomOnDoubleClick={false} panOnScroll disableKeyboardA11y nodeDragThreshold={3} onlyRenderVisibleElements={doc.nodes.length > 150} proOptions={{ hideAttribution: true }}
					>
						{settings.grid && <Background variant={BackgroundVariant.Dots} gap={24} size={1.3} color="var(--sm-canvas-dot)" />}
						{settings.minimap && doc.nodes.length > 0 && <MiniMap<MindRFNode> className="sm-minimap" pannable zoomable nodeColor={(n) => colorOf(n.data.node, n.data.item?.color)} nodeStrokeWidth={0} nodeBorderRadius={3} maskColor="var(--sm-minimap-mask)" ariaLabel="Mini map" />}
					</ReactFlow>
				</div>

				<Toolbar
					title={doc.title || host.fileName()} sourceName={host.sourceName()} sourceExists={sourceExists} dir={dir} generating={run.generating} progress={run.progress} hasNodes={st.doc.nodes.length > 0 && !streaming}
					onDir={(d) => {
						if (d !== dir) relayoutTo(d);
					}}
					onRelayout={() => relayoutTo(dir)} onGenerate={host.generate} onCancel={host.cancel} onOpenSource={host.openSource} onExport={host.exportCanvas} onSettings={host.openSettings}
					historyOpen={historyOpen} versionCount={st.doc.versions.length}
					onHistory={() => {
						if (historyOpen) viewVersion(null);
						setHistoryOpen(!historyOpen);
					}}
				/>
				{historyOpen && (
					<History
						versions={st.doc.versions} viewingId={viewing?.id ?? null} unsaved={hasUnsavedChanges(st.doc)} readOnly={run.generating}
						onSave={(label) => commit(addVersion(store.doc, snapshot(store.doc, label, "manual"), maxVersions))}
						onView={(v) => viewVersion(v)} onRestore={restore}
						onDelete={(v) => {
							if (viewing?.id === v.id) viewVersion(null);
							commit(deleteVersion(store.doc, v.id));
						}}
						onClose={() => {
							if (viewing) viewVersion(null);
							setHistoryOpen(false);
						}}
					/>
				)}
				{viewing && (
					<div className="sm-version-bar" role="status">
						<span className="sm-version-dot" />
						<span>Viewing <b>{viewing.label}</b> · {formatWhen(viewing.at)} · read-only</span>
						<button type="button" className="sm-btn is-ghost is-sm" onClick={() => viewVersion(null)}>Back to current</button>
						<button type="button" className="sm-btn mod-cta is-sm" onClick={() => restore(viewing)}>Restore this version</button>
					</div>
				)}
				{doc.nodes.length > 0 && <Search ref={searchRef} query={query} count={matches.length} index={matchIdx} onQuery={onQuery} onNext={onNextMatch} />}
				<Banners run={run} streamedCount={streaming && run.generating ? doc.nodes.length : 0} sourceExists={sourceExists} doc={st.doc} staleCount={streaming ? 0 : st.doc.nodes.filter((n) => n.stale).length} onRetry={host.generate} onKeepStale={() => commit(keepStale(store.doc))} onRemoveStale={() => commit(removeStale(store.doc))} />
				{doc.nodes.length === 0 && <EmptyState run={run} sourceExists={sourceExists} sourceName={host.sourceName()} onGenerate={host.generate} onStop={host.cancel} />}
				{single && inspectorOpen && editingId !== single.id && (
					<Inspector
						node={single} isRoot={single.id === root?.id} childCount={kids.get(single.id)?.length ?? 0} detached={isDetached(single)}
						canRegenerate={sourceExists && !run.generating} canSummarize={sourceExists && !run.generating}
						item={host.itemVisual(single.item)} picker={picker} canRevealItem={host.canRevealItem()} pickRequest={pickRequest}
						onRevealItem={(id) => {
							host.revealItem(id);
						}}
						onSetItem={(id) => commit(updateNode(store.doc, single.id, id === undefined ? { item: host.matchItem(single.label), itemManual: false } : { item: id, itemManual: true }))}
						onSummarize={(onText) => host.summarize(single.id, onText)}
						onPatch={(patch, edited) => commit(updateNode(store.doc, single.id, patch, edited))}
						onClose={() => setInspectorOpen(false)}
						onReveal={() => host.revealSource(single.anchor, { label: single.label, summary: single.summary })}
						onRegenerate={() => host.regenerateBranch(single.id)}
						onDelete={() => commit(deleteNodes(store.doc, [single.id]))}
					/>
				)}
				<ZoomBar canUndo={st.canUndo && !streaming} canRedo={st.canRedo && !streaming} onUndo={store.undo} onRedo={store.redo} reduced={reduced} />
				{doc.nodes.length > 0 && !streaming && <div className="sm-hint">Tab child · Enter sibling · F2 edit · Space collapse · ⌫ delete</div>}
				<div className="sm-visually-hidden" aria-live="polite">{announce}</div>
			</div>
		</MindContext.Provider>
	);
}
