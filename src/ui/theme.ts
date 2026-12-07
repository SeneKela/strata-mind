import type { MindNode, NodeType } from "../model/types";

export const TYPE_META: Record<NodeType, { label: string; color: string; icon: string }> = {
	root: { label: "Root", color: "#0d99ff", icon: "target" },
	topic: { label: "Topic", color: "#9747ff", icon: "lightbulb" },
	subtopic: { label: "Subtopic", color: "#14ae5c", icon: "git-branch" },
	detail: { label: "Detail", color: "#8a8a8a", icon: "align-left" },
	question: { label: "Question", color: "#ffa629", icon: "help-circle" },
	action: { label: "Action", color: "#f24822", icon: "check-circle-2" },
};
export const SWATCHES = ["#0d99ff", "#9747ff", "#14ae5c", "#ffa629", "#f24822", "#ff24bd", "#00b5ce", "#8a8a8a"];
export const colorOf = (n: MindNode, itemColor?: string | null): string => n.color ?? itemColor ?? TYPE_META[n.type].color;
export const cls = (...parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(" ");
export const prefersReducedMotion = (doc: Document): boolean => doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
