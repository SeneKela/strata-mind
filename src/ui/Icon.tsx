import { useEffect, useRef, type CSSProperties, type ReactElement } from "react";
import { setIcon } from "obsidian";

export function Icon({ name, size = 16, className }: { name: string; size?: number; className?: string }): ReactElement {
	const ref = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		el.empty();
		setIcon(el, name);
	}, [name]);
	return <span ref={ref} className={"sm-ic" + (className ? " " + className : "")} aria-hidden="true" style={{ "--icon-size": `${size}px` } as CSSProperties} />;
}
