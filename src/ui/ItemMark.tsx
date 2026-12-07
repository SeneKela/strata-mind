import type { CSSProperties, ReactElement } from "react";
import type { ItemVisual } from "../integrations/strataLinks";
import { cls } from "./theme";

/** Strata Links visual of an item: avatar badge (people), colored tag (projects), monogram (accounts). */
export function ItemMark({ v, size = 22, className }: { v: ItemVisual; size?: number; className?: string }): ReactElement {
	const style = { "--sm-item": v.color, "--sm-mark-size": `${size}px`, "--sm-mark-font": `${Math.round(size * 0.42)}px` } as CSSProperties;
	if (v.display === "badge") return <span className={cls("sm-item-mark is-badge", className)} style={{ ...style, "--sm-avatar": `url("${v.avatar ?? ""}")` } as CSSProperties} role="img" aria-label={`${v.typeName}: ${v.name}`} />;
	if (v.display === "monogram") return <span className={cls("sm-item-mark is-monogram", className)} style={style} aria-label={`${v.typeName}: ${v.name}`}>{v.initials}</span>;
	return (
		<span className={cls("sm-item-mark is-tag", className)} style={style} aria-label={`${v.typeName}: ${v.name}`}>
			<span className="sm-item-dot" />
		</span>
	);
}
