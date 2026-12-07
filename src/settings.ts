import type { LayoutDirection } from "./model/types";

export const SETTINGS_VERSION = 3;

export interface StrataMindSettings {
	settingsVersion: number;
	ollamaUrl: string;
	model: string;
	temperature: number;
	seed: number;
	timeoutSec: number;
	keepAlive: string;
	maxNodes: number;
	maxDepth: number;
	language: string;
	chunkSize: number;
	systemPrompt: string;
	persistentCache: boolean;
	cacheMaxMB: number;
	autoSyncDefault: boolean;
	debounceSec: number;
	staleMode: "keep" | "delete";
	outputFolder: string;
	insertPreview: boolean;
	versionsToKeep: number;
	useStrataLinks: boolean;
	/** Add a node for each person/project/account of the note the AI left out. */
	ensureItemNodes: boolean;
	headerVisibility: "all" | "linked";
	openIn: "split" | "tab";
	layout: LayoutDirection;
	stylePreset: "figma" | "native";
	minimap: boolean;
	grid: boolean;
	debug: boolean;
	autoSyncNotes: string[];
	onboardingDone: boolean;
}

export const DEFAULT_SETTINGS: StrataMindSettings = {
	settingsVersion: SETTINGS_VERSION, ollamaUrl: "http://localhost:11434", model: "qwen2.5:7b", temperature: 0, seed: 42, timeoutSec: 180, keepAlive: "15m",
	maxNodes: 40, maxDepth: 4, language: "auto", chunkSize: 6000, systemPrompt: "", persistentCache: true, cacheMaxMB: 5, autoSyncDefault: false,
	debounceSec: 5, staleMode: "keep", outputFolder: "", insertPreview: true, versionsToKeep: 20, useStrataLinks: true, ensureItemNodes: true,
	headerVisibility: "all", openIn: "split", layout: "LR", stylePreset: "figma", minimap: true, grid: true, debug: false, autoSyncNotes: [], onboardingDone: false,
};

export function migrateSettings(s: StrataMindSettings): StrataMindSettings {
	if ((s.settingsVersion ?? 1) < 2) {
		if (s.temperature === 0.2) s.temperature = 0;
		if (s.keepAlive === "5m") s.keepAlive = "15m";
	}
	s.settingsVersion = SETTINGS_VERSION;
	return s;
}

export const RECOMMENDED_MODELS = [
	{ name: "qwen2.5:7b", size: "≈ 4.7 GB", note: "Best quality", tag: "Recommended" },
	{ name: "llama3.2:3b", size: "≈ 2.0 GB", note: "Fast, good on laptops", tag: "" },
	{ name: "qwen2.5:3b", size: "≈ 1.9 GB", note: "Lightest, multilingual", tag: "" },
] as const;
