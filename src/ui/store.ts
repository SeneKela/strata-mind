/** View state + undo/redo: a tiny external store (useSyncExternalStore) with immutable snapshots. */
import type { MindMapFile, Size } from "../model/types";
import type { NoteRunState } from "../sync/syncManager";

export interface StoreState {
	doc: MindMapFile;
	canUndo: boolean;
	canRedo: boolean;
	recent: ReadonlySet<string>;
	run: NoteRunState;
	loadSeq: number;
	preview: MindMapFile | null;
	itemsRev: number;
}

const HISTORY_LIMIT = 100;
const IDLE: NoteRunState = { generating: false, progress: "", error: null };

/** All public members are arrow functions: safe to pass around unbound. */
export class MindStore {
	private undoStack: MindMapFile[] = [];
	private redoStack: MindMapFile[] = [];
	private listeners = new Set<() => void>();
	state: StoreState;
	onPersist: () => void = () => undefined;
	readonly measured = new Map<string, Size>();

	constructor(doc: MindMapFile) {
		this.state = { doc, canUndo: false, canRedo: false, recent: new Set(), run: IDLE, loadSeq: 0, preview: null, itemsRev: 0 };
	}

	subscribe = (fn: () => void): (() => void) => {
		this.listeners.add(fn);
		return () => this.listeners.delete(fn);
	};
	getSnapshot = (): StoreState => this.state;

	private set(patch: Partial<StoreState>): void {
		this.state = { ...this.state, ...patch, canUndo: this.undoStack.length > 0, canRedo: this.redoStack.length > 0 };
		for (const l of this.listeners) l();
	}

	get doc(): MindMapFile { return this.state.doc; }
	bumpItems = (): void => this.set({ itemsRev: this.state.itemsRev + 1 });

	setPreview = (doc: MindMapFile, added: string[]): void => {
		const recent = new Set(this.state.recent);
		for (const id of added) recent.add(id);
		this.set({ preview: doc, recent });
	};
	clearPreview = (): void => {
		if (this.state.preview) this.set({ preview: null });
	};
	commit = (next: MindMapFile): void => {
		if (next === this.state.doc) return;
		this.undoStack.push(this.state.doc);
		if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
		this.redoStack = [];
		this.set({ doc: next });
		this.onPersist();
	};
	patchSilently = (next: MindMapFile): void => {
		if (next === this.state.doc) return;
		this.set({ doc: next });
		this.onPersist();
	};
	applyMerge = (next: MindMapFile, added: string[]): void => {
		const streamed = this.state.preview !== null;
		this.commit(next);
		this.set({ preview: null, recent: streamed ? new Set() : new Set(added) });
	};
	clearRecent = (): void => {
		if (this.state.recent.size) this.set({ recent: new Set() });
	};
	load = (doc: MindMapFile): void => {
		this.undoStack = [];
		this.redoStack = [];
		this.set({ doc, recent: new Set(), loadSeq: this.state.loadSeq + 1, preview: null });
	};
	replaceExternal = (doc: MindMapFile): void => {
		this.undoStack.push(this.state.doc);
		this.redoStack = [];
		this.set({ doc });
	};
	setRun = (run: NoteRunState): void => this.set({ run });
	undo = (): void => {
		const prev = this.undoStack.pop();
		if (!prev) return;
		this.redoStack.push(this.state.doc);
		this.set({ doc: prev });
		this.onPersist();
	};
	redo = (): void => {
		const next = this.redoStack.pop();
		if (!next) return;
		this.undoStack.push(this.state.doc);
		this.set({ doc: next });
		this.onPersist();
	};
}
