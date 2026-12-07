import { Modal, type App } from "obsidian";

export interface ConfirmAction { label: string; cta?: boolean; warning?: boolean; run: () => void | Promise<void> }

export class ConfirmModal extends Modal {
	constructor(app: App, private opts: { title: string; body: string; actions: ConfirmAction[] }) {
		super(app);
	}
	onOpen(): void {
		this.modalEl.addClass("sm-modal", "sm-scope", "sm-confirm");
		this.titleEl.setText(this.opts.title);
		this.contentEl.createEl("p", { cls: "sm-confirm-body", text: this.opts.body });
		const foot = this.contentEl.createDiv({ cls: "sm-modal-footer" });
		foot.createEl("button", { cls: "sm-btn", text: "Cancel" }).addEventListener("click", () => this.close());
		for (const a of this.opts.actions) {
			const b = foot.createEl("button", { cls: "sm-btn" + (a.cta ? " mod-cta" : "") + (a.warning ? " mod-warning" : ""), text: a.label });
			b.addEventListener("click", () => {
				this.close();
				void a.run();
			});
		}
	}
	onClose(): void {
		this.contentEl.empty();
	}
}
