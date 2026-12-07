import { createContext, useContext } from "react";

export interface MindCtx {
	editingId: string | null;
	startEdit: (id: string) => void;
	commitEdit: (id: string, label: string, summary: string) => void;
	cancelEdit: () => void;
	toggleCollapse: (id: string) => void;
	removeEdge: (id: string) => void;
	readOnly: boolean;
}

export const MindContext = createContext<MindCtx | null>(null);

export function useMind(): MindCtx {
	const ctx = useContext(MindContext);
	if (!ctx) throw new Error("MindContext missing");
	return ctx;
}
