import { useCallback, useEffect, useRef } from "react";
import { useReactFlow, type Viewport } from "@xyflow/react";
import type { MindStore } from "../store";

export function useViewportSync(store: MindStore, loadSeq: number, nodeCount: number, streaming: boolean, duration: number) {
	const rf = useReactFlow();
	useEffect(() => {
		const v = store.doc.viewport;
		const isDefault = v.x === 0 && v.y === 0 && v.zoom === 1;
		const t = window.setTimeout(() => {
			if (isDefault) void rf.fitView({ padding: 0.2, duration: 0 });
			else void rf.setViewport(v);
		}, 60);
		return () => window.clearTimeout(t);
	}, [loadSeq]);
	const prevCount = useRef(nodeCount);
	const followStream = useRef(false);
	useEffect(() => {
		const was = prevCount.current;
		prevCount.current = nodeCount;
		if (was === 0 && nodeCount > 0) followStream.current = streaming;
		if (!streaming) followStream.current = false;
		if ((was === 0 && nodeCount > 0) || (followStream.current && nodeCount !== was)) {
			const t = window.setTimeout(() => void rf.fitView({ padding: 0.2, duration, maxZoom: 1 }), 80);
			return () => window.clearTimeout(t);
		}
	}, [nodeCount, streaming, rf, duration]);
	const onMoveEnd = useCallback((e: MouseEvent | TouchEvent | null, vp: Viewport) => {
		if (!e) return;
		followStream.current = false;
		const v = store.doc.viewport;
		if (Math.round(v.x) !== Math.round(vp.x) || Math.round(v.y) !== Math.round(vp.y) || Math.abs(v.zoom - vp.zoom) > 0.01) store.patchSilently({ ...store.doc, viewport: vp });
	}, [store]);
	return { onMoveEnd };
}
