import type { Anchor } from "../model/types";
import type { StrataMindSettings } from "../settings";
import type { ItemVisual } from "../integrations/strataLinks";
import type { MindStore } from "./store";

export interface SummaryRun { done: Promise<string>; cancel: () => void }
export interface PickerItem { id: string; name: string; aliases: string[]; type: string; meta: string; visual: ItemVisual }
export interface PickerData { types: { id: string; name: string; singular: string }[]; items: PickerItem[]; suggested: string[] }

/** What the React app needs from the Obsidian view. Function-typed properties: safe to pass unbound. */
export interface ViewHost {
	store: MindStore;
	settings: () => StrataMindSettings;
	fileName: () => string;
	sourceName: () => string;
	sourceExists: () => boolean;
	parseError: () => string | null;
	rawText: () => string;
	revealSource: (anchor: Anchor, hint?: { label: string; summary: string }) => void;
	openSource: () => void;
	generate: () => void;
	cancel: () => void;
	regenerateBranch: (nodeId: string) => void;
	exportCanvas: () => void;
	openSettings: () => void;
	summarize: (nodeId: string, onText: (partial: string) => void) => SummaryRun;
	itemVisual: (id: string | null | undefined) => ItemVisual | null;
	itemPicker: () => PickerData | null;
	revealItem: (id: string) => boolean;
	canRevealItem: () => boolean;
	matchItem: (label: string) => string | null;
}
