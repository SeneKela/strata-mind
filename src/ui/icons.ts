import { addIcon } from "obsidian";

export const CANVAS_EXPORT_PATHS =
	'<path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7"/>' +
	'<rect x="6.5" y="13.5" width="4" height="4" rx="1"/><rect x="12.5" y="8.5" width="4" height="4" rx="1"/>' +
	'<path d="M10.5 15.5h1a1 1 0 0 0 1-1v-2"/><path d="M16 3h5v5"/><path d="m21 3-5 5"/>';

export function registerIcons(): void {
	addIcon("strata-canvas-export", `<g transform="scale(4.1667)" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${CANVAS_EXPORT_PATHS}</g>`);
}
