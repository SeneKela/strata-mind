/** Short first-run setup: Ollama running → model ready → map a note. */
import { Modal, Notice, Platform, setIcon } from "obsidian";
import type StrataMindPlugin from "../main";
import { RECOMMENDED_MODELS } from "../settings";
import type { ModelInfo } from "../ollama/client";

type Status = "checking" | "ok" | "todo";
const gb = (bytes: number): string => (bytes ? `${(bytes / 1e9).toFixed(1)} GB` : "");

export class OnboardingModal extends Modal {
	private ollama: Status = "checking";
	private version = "";
	private models: ModelInfo[] = [];
	private pulling: { name: string; ratio: number | null; status: string; abort: AbortController } | null = null;
	private poll: number | undefined;
	private pullTrack: HTMLElement | null = null;
	private pullText: HTMLElement | null = null;
	private finished = false;
	private choosing = false;

	constructor(private plugin: StrataMindPlugin, private onReady?: () => void) {
		super(plugin.app);
	}

	private isInstalled(name: string): boolean { return this.models.some((x) => x.name === name || x.name === `${name}:latest`); }
	private get modelOk(): boolean { return Boolean(this.plugin.settings.model) && this.isInstalled(this.plugin.settings.model); }

	onOpen(): void {
		this.modalEl.addClass("sm-modal", "sm-scope", "sm-onboarding");
		this.titleEl.setText("Set up Strata Mind");
		this.render();
		void this.check();
		const win = this.modalEl.ownerDocument.defaultView ?? window;
		this.poll = win.setInterval(() => {
			if (this.ollama !== "ok" && !this.pulling) void this.check(true);
		}, 3000);
	}

	onClose(): void {
		(this.modalEl.ownerDocument.defaultView ?? window).clearInterval(this.poll);
		this.pulling?.abort.abort();
		this.contentEl.empty();
	}

	private async check(silent = false): Promise<void> {
		if (!silent) {
			this.ollama = "checking";
			this.render();
		}
		const before = this.ollama;
		try {
			this.version = await this.plugin.ollama.version();
			this.models = await this.plugin.ollama.models();
			this.ollama = "ok";
		} catch {
			this.ollama = "todo";
			this.models = [];
		}
		if (!silent || before !== this.ollama) this.render();
	}

	/** Progress via a CSS variable (no inline style properties). */
	private setProgress(ratio: number | null): void {
		if (!this.pullTrack) return;
		this.pullTrack.toggleClass("is-indeterminate", ratio === null);
		this.pullTrack.setCssProps({ "--sm-progress": ratio === null ? "40%" : `${Math.round(ratio * 100)}%` });
	}

	private render(): void {
		const el = this.contentEl;
		el.empty();
		const hero = el.createDiv({ cls: "sm-hero" });
		setIcon(hero.createDiv({ cls: "sm-hero-icon" }), "git-fork");
		const ht = hero.createDiv();
		ht.createDiv({ cls: "sm-hero-title", text: "Turn notes into mind maps, locally" });
		ht.createDiv({ cls: "sm-muted sm-small", text: "Strata Mind uses Ollama, a free app that runs AI models on your computer. Two quick steps." });
		const steps = el.createDiv({ cls: "sm-steps" });
		this.stepOllama(steps);
		this.stepModel(steps);
		this.stepReady(steps);
		const priv = el.createDiv({ cls: "sm-priv sm-small" });
		setIcon(priv.createSpan({ cls: "sm-lock" }), "lock");
		priv.createSpan({ text: "Your notes never leave your computer. No account, no cloud, no telemetry." });
		const foot = el.createDiv({ cls: "sm-modal-footer" });
		foot.createEl("button", { cls: "sm-btn is-ghost sm-left", text: "Skip for now" }).addEventListener("click", () => this.close());
		const done = foot.createEl("button", { cls: "sm-btn mod-cta", text: this.onReady ? "Continue" : "Start mapping" });
		done.disabled = !(this.ollama === "ok" && this.modelOk) || Boolean(this.pulling);
		done.addEventListener("click", () => void this.finish());
	}

	private step(parent: HTMLElement, n: number, status: Status | "locked", title: string): HTMLElement {
		const s = parent.createDiv({ cls: `sm-step is-${status}` });
		const ic = s.createSpan({ cls: "sm-step-icon" });
		if (status === "ok") setIcon(ic, "check-circle-2");
		else if (status === "checking") ic.createSpan({ cls: "sm-spinner" });
		else ic.createSpan({ cls: "sm-step-n", text: String(n) });
		const body = s.createDiv({ cls: "sm-step-body" });
		body.createDiv({ cls: "sm-step-title", text: title });
		return body;
	}

	private async applyUrl(value: string): Promise<void> {
		const v = value.trim().replace(/\/+$/, "");
		if (v && v !== this.plugin.settings.ollamaUrl) {
			this.plugin.settings.ollamaUrl = v;
			await this.plugin.saveSettings();
		}
		await this.check();
	}

	private stepOllama(parent: HTMLElement): void {
		const body = this.step(parent, 1, this.ollama, this.ollama === "ok" ? "Ollama is running" : this.ollama === "checking" ? "Looking for Ollama…" : "Install and open Ollama");
		if (this.ollama === "ok") {
			body.createDiv({ cls: "sm-muted sm-small", text: `Version ${this.version} · ${this.plugin.settings.ollamaUrl}` });
			return;
		}
		if (this.ollama === "checking") return;
		if (Platform.isMobile) body.createDiv({ cls: "sm-muted sm-small", text: "On mobile, use Ollama running on a computer in the same network: turn on “Expose Ollama to the network” in its settings, then enter the computer's address below." });
		else {
			const os = Platform.isMacOS ? "macOS" : Platform.isWin ? "Windows" : "Linux";
			body.createDiv({ cls: "sm-muted sm-small", text: `Download Ollama for ${os}, install it and open it. This page detects it automatically.` });
			const dl = body.createDiv({ cls: "sm-inline-actions" }).createEl("button", { cls: "sm-btn mod-cta" });
			setIcon(dl.createSpan({ cls: "sm-btn-ic" }), "download");
			dl.createSpan({ text: "Download Ollama" });
			dl.addEventListener("click", () => window.open(Platform.isLinux ? "https://ollama.com/download/linux" : "https://ollama.com/download"));
		}
		const urlRow = body.createDiv({ cls: "sm-url-row" });
		const input = urlRow.createEl("input", { type: "text", value: this.plugin.settings.ollamaUrl, attr: { "aria-label": "Ollama address", spellcheck: "false" } });
		urlRow.createEl("button", { cls: "sm-btn", text: "Check again" }).addEventListener("click", () => void this.applyUrl(input.value));
		body.createDiv({ cls: "sm-faint sm-small", text: "Checking every few seconds…" });
	}

	private stepModel(parent: HTMLElement): void {
		const locked = this.ollama !== "ok";
		const ready = !locked && this.modelOk && !this.choosing && !this.pulling;
		const body = this.step(parent, 2, locked ? "locked" : ready ? "ok" : "todo", ready ? `Model ready: ${this.plugin.settings.model}` : "Download a model or use an installed model");
		if (locked) {
			body.createDiv({ cls: "sm-faint sm-small", text: "Available once Ollama is running." });
			return;
		}
		if (ready) {
			body.createEl("button", { cls: "sm-link-btn", text: "Use another model" }).addEventListener("click", () => {
				this.choosing = true;
				this.render();
			});
			return;
		}
		body.createDiv({ cls: "sm-sub", text: "Download" });
		const grid = body.createDiv({ cls: "sm-models" });
		for (const rec of RECOMMENDED_MODELS) {
			const installed = this.isInstalled(rec.name);
			const current = rec.name === this.plugin.settings.model && installed;
			const card = grid.createEl("button", { cls: "sm-model" + (installed ? " is-installed" : "") + (current ? " is-current" : "") });
			card.disabled = Boolean(this.pulling);
			const top = card.createDiv({ cls: "sm-model-top" });
			top.createSpan({ cls: "sm-model-name", text: rec.name });
			if (rec.tag) top.createSpan({ cls: "sm-badge", text: rec.tag });
			card.createDiv({ cls: "sm-model-meta", text: `${rec.size} · ${rec.note}` });
			const cta = card.createDiv({ cls: "sm-model-cta" });
			setIcon(cta.createSpan({ cls: "sm-model-cta-ic" }), installed ? "check" : "download");
			cta.createSpan({ text: current ? "In use" : installed ? "Installed · Use" : "Download" });
			card.addEventListener("click", () => void (installed ? this.use(rec.name) : this.pull(rec.name)));
		}
		if (this.pulling) {
			const box = body.createDiv({ cls: "sm-pull" });
			const head = box.createDiv({ cls: "sm-pull-head" });
			head.createSpan({ cls: "sm-spinner" });
			this.pullText = head.createSpan({ cls: "sm-small", text: `${this.pulling.name} · ${this.pulling.status || "Starting…"}` });
			head.createEl("button", { cls: "sm-btn is-ghost is-sm", text: "Cancel" }).addEventListener("click", () => this.pulling?.abort.abort());
			this.pullTrack = box.createDiv({ cls: "sm-track" });
			this.pullTrack.createDiv({ cls: "sm-fill" });
			this.setProgress(this.pulling.ratio);
		}
		body.createDiv({ cls: "sm-sub", text: "Or use a model installed on this computer" });
		if (!this.models.length) {
			body.createDiv({ cls: "sm-faint sm-small", text: "No models installed yet." });
			return;
		}
		const row = body.createDiv({ cls: "sm-url-row" });
		const wrap = row.createDiv({ cls: "sm-select" });
		const sel = wrap.createEl("select", { attr: { "aria-label": "Installed models" } });
		for (const m of this.models) sel.createEl("option", { value: m.name, text: `${m.name}${m.size ? ` · ${gb(m.size)}` : ""}` });
		const preferred = this.models.find((m) => m.name === this.plugin.settings.model || m.name === `${this.plugin.settings.model}:latest`);
		if (preferred) sel.value = preferred.name;
		setIcon(wrap.createSpan({ cls: "sm-select-chevron", attr: { "aria-hidden": "true" } }), "chevron-down");
		const use = row.createEl("button", { cls: "sm-btn", text: "Use this model" });
		use.disabled = Boolean(this.pulling);
		use.addEventListener("click", () => void this.use(sel.value));
	}

	private stepReady(parent: HTMLElement): void {
		const ready = this.ollama === "ok" && this.modelOk && !this.choosing;
		const line = this.step(parent, 3, ready ? "ok" : "locked", "Map a note").createDiv({ cls: (ready ? "sm-muted" : "sm-faint") + " sm-small sm-inline-ic" });
		line.createSpan({ text: "Open any note and click the " });
		setIcon(line.createSpan({ cls: "sm-kbd-ic" }), "git-fork");
		line.createSpan({ text: " icon in its header. Right-click it for more options." });
	}

	private async use(name: string): Promise<void> {
		this.plugin.settings.model = name;
		this.choosing = false;
		await this.plugin.saveSettings();
		this.render();
	}

	private async pull(name: string): Promise<void> {
		const abort = new AbortController();
		this.pulling = { name, ratio: null, status: "", abort };
		this.render();
		try {
			await this.plugin.ollama.pull(name, (ratio, status) => {
				if (!this.pulling) return;
				this.pulling.ratio = ratio;
				this.pulling.status = status;
				this.setProgress(ratio);
				this.pullText?.setText(`${name} · ${status}${ratio !== null ? ` · ${Math.round(ratio * 100)}%` : ""}`);
			}, abort.signal);
			this.pulling = null;
			this.choosing = false;
			this.plugin.settings.model = name;
			await this.plugin.saveSettings();
			new Notice(`${name} is ready`);
			await this.check(true);
			this.render();
		} catch (e) {
			const cancelled = abort.signal.aborted;
			this.pulling = null;
			if (!cancelled) new Notice(`Download failed: ${e instanceof Error ? e.message : String(e)}. Check that Ollama is still open and try again.`, 8000);
			this.render();
		}
	}

	private async finish(): Promise<void> {
		if (this.finished) return;
		this.finished = true;
		this.plugin.settings.onboardingDone = true;
		await this.plugin.saveSettings();
		this.close();
		this.onReady?.();
	}
}
