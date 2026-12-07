/** Tiny live preview of a mind map, rendered from a ```strata-mind``` code block. */
import { MarkdownRenderChild, setIcon, TFile, type MarkdownPostProcessorContext } from "obsidian";
import type StrataMindPlugin from "../main";
import { parse } from "../model/fileFormat";
import { parsePreviewSource, previewModel } from "../export/markdown";
import type { MindMapFile } from "../model/types";
import { colorOf } from "./theme";

const SVG_NS = "http://www.w3.org/2000/svg";
function svgEl<K extends keyof SVGElementTagNameMap>(parent: Element, tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
	const el = parent.ownerDocument.createElementNS(SVG_NS, tag);
	for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
	parent.appendChild(el);
	return el;
}

class PreviewChild extends MarkdownRenderChild {
	private timer: number | undefined;
	constructor(el: HTMLElement, private plugin: StrataMindPlugin, private linktext: string, private sourcePath: string) {
		super(el);
	}
	onload(): void {
		void this.render();
		this.registerEvent(this.plugin.app.vault.on("modify", (f) => {
			if (f instanceof TFile && f === this.file()) {
				window.clearTimeout(this.timer);
				this.timer = window.setTimeout(() => void this.render(), 300);
			}
		}));
		this.register(() => window.clearTimeout(this.timer));
	}
	private file(): TFile | null {
		return this.plugin.app.metadataCache.getFirstLinkpathDest(this.linktext, this.sourcePath);
	}
	private async render(): Promise<void> {
		const el = this.containerEl;
		el.empty();
		el.addClass("sm-preview");
		const file = this.file();
		if (!file) {
			el.createDiv({ cls: "sm-preview-missing", text: `Mind map not found: ${this.linktext}` });
			return;
		}
		let doc: MindMapFile;
		try {
			doc = parse(await this.plugin.app.vault.cachedRead(file), "");
		} catch {
			el.createDiv({ cls: "sm-preview-missing", text: `Can't read ${file.name}` });
			return;
		}
		const catalog = this.plugin.links.catalog;
		const model = previewModel(doc, (n) => colorOf(n, catalog?.visual(n.item)?.color));
		const open = (): void => void this.plugin.controller.openMapFile(file);
		const card = el.createDiv({ cls: "sm-preview-card", attr: { role: "button", tabindex: "0", "aria-label": `Open mind map ${file.basename}` } });
		card.addEventListener("click", open);
		card.addEventListener("keydown", (e) => {
			if (e.key === "Enter" || e.key === " ") {
				e.preventDefault();
				open();
			}
		});
		const stage = card.createDiv({ cls: "sm-preview-stage" });
		if (model.rects.length) {
			const svg = svgEl(stage, "svg", { viewBox: `0 0 ${model.width} ${model.height}`, preserveAspectRatio: "xMidYMid meet", "aria-hidden": "true" });
			for (const e of model.edges) svgEl(svg, "path", { d: e.d, class: e.cross ? "smp-edge is-cross" : "smp-edge" });
			for (const r of model.rects) {
				const g = svgEl(svg, "g", { class: r.root ? "smp-node is-root" : "smp-node" });
				// Colors are SVG presentation attributes (no inline styles).
				svgEl(g, "rect", { x: r.x, y: r.y, width: r.w, height: r.h, rx: 8, class: "smp-card", ...(r.root ? { fill: r.color } : {}) });
				svgEl(g, "rect", { x: r.x + 14, y: r.y + 14, width: 22, height: 22, rx: 6, class: "smp-ic", fill: r.root ? "#ffffff" : r.color });
				svgEl(g, "text", { x: r.x + 44, y: r.y + 30, class: "smp-label" }).textContent = r.label;
			}
		}
		const foot = card.createDiv({ cls: "sm-preview-foot" });
		setIcon(foot.createSpan({ cls: "sm-preview-ic" }), "git-fork");
		foot.createSpan({ cls: "sm-preview-title", text: doc.title || file.basename });
		foot.createSpan({ cls: "sm-preview-meta", text: `${doc.nodes.filter((n) => !n.stale).length} nodes` });
		const cta = foot.createSpan({ cls: "sm-preview-open" });
		cta.createSpan({ text: "Open" });
		setIcon(cta.createSpan(), "arrow-up-right");
	}
}

export function registerPreview(plugin: StrataMindPlugin, lang: string): void {
	plugin.registerMarkdownCodeBlockProcessor(lang, (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
		const link = parsePreviewSource(source);
		if (!link) {
			el.createDiv({ cls: "sm-preview-missing", text: "strata-mind: add a line like `map: My note.mindmap`" });
			return;
		}
		ctx.addChild(new PreviewChild(el, plugin, link, ctx.sourcePath));
	});
}
