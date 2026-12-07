import type { ReactElement } from "react";
import { Icon } from "./Icon";

export interface RunButtonProps { running: boolean; hasNodes: boolean; disabled: boolean; progress: string; onGenerate: () => void; onStop: () => void }

export function RunButton(p: RunButtonProps): ReactElement {
	if (!p.running)
		return (
			<button type="button" className="sm-btn mod-cta sm-run" onClick={p.onGenerate} disabled={p.disabled}>
				<Icon name="sparkles" size={14} />
				{p.hasNodes ? "Regenerate" : "Generate"}
			</button>
		);
	return (
		<button type="button" className="sm-btn sm-run is-running" onClick={p.onStop} aria-label={`Stop generation. ${p.progress}`} title={p.progress ? `${p.progress} Click to stop.` : "Click to stop"}>
			<span className="sm-run-layer sm-run-busy" aria-hidden="true"><span className="sm-run-dots"><i /><i /><i /></span>Generating</span>
			<span className="sm-run-layer sm-run-stop" aria-hidden="true"><span className="sm-run-square" />Stop</span>
		</button>
	);
}
