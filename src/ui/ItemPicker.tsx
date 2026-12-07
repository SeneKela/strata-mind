/** Filterable item picker: ranked search, table filter chips, “In this note” first, full keyboard support. */
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { searchItems } from "../integrations/strataLinks";
import { normalize } from "../util/text";
import { Icon } from "./Icon";
import { ItemMark } from "./ItemMark";
import { cls } from "./theme";
import type { PickerData, PickerItem } from "./host";

const MAX_ROWS = 60;

function Highlight({ text, query }: { text: string; query: string }): ReactElement {
	const q = normalize(query);
	if (!q) return <>{text}</>;
	const plain = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
	const i = plain.indexOf(q);
	if (i < 0 || plain.length !== text.length) return <>{text}</>;
	return (
		<>
			{text.slice(0, i)}
			<mark className="sm-pick-hl">{text.slice(i, i + q.length)}</mark>
			{text.slice(i + q.length)}
		</>
	);
}

export interface ItemPickerProps { data: PickerData; current: string | null; initialQuery?: string; onPick: (id: string) => void; onClose: () => void }

export function ItemPicker({ data, current, initialQuery = "", onPick, onClose }: ItemPickerProps): ReactElement {
	const [query, setQuery] = useState(initialQuery);
	const [filter, setFilter] = useState<string>("all");
	const [active, setActive] = useState(0);
	const input = useRef<HTMLInputElement>(null);
	const list = useRef<HTMLDivElement>(null);

	useEffect(() => {
		input.current?.focus({ preventScroll: true });
		input.current?.select();
	}, []);

	const counts = useMemo(() => {
		const c = new Map<string, number>();
		for (const it of data.items) c.set(it.type, (c.get(it.type) ?? 0) + 1);
		return c;
	}, [data.items]);

	const sections = useMemo(() => {
		const pool = filter === "all" ? data.items : data.items.filter((i) => i.type === filter);
		const ranked = searchItems(pool, query);
		const suggested = new Set(data.suggested);
		const out: { title: string; items: PickerItem[] }[] = [];
		const inNote = ranked.filter((i) => suggested.has(i.id));
		if (query.trim()) {
			const rest = ranked.filter((i) => !suggested.has(i.id));
			if (inNote.length) out.push({ title: "In this note", items: inNote });
			if (rest.length) out.push({ title: inNote.length ? "Everywhere" : "Results", items: rest });
		} else {
			if (inNote.length) out.push({ title: "In this note", items: inNote });
			for (const t of data.types) {
				const items = ranked.filter((i) => i.type === t.id && !suggested.has(i.id));
				if (items.length) out.push({ title: t.name, items });
			}
		}
		let left = MAX_ROWS;
		return out.map((s) => {
			const items = s.items.slice(0, Math.max(0, left));
			left -= items.length;
			return { ...s, items };
		}).filter((s) => s.items.length);
	}, [data, filter, query]);

	const flat = useMemo(() => sections.flatMap((s) => s.items), [sections]);
	const total = useMemo(() => searchItems(filter === "all" ? data.items : data.items.filter((i) => i.type === filter), query).length, [data.items, filter, query]);

	useEffect(() => setActive(0), [query, filter]);
	useEffect(() => {
		list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
	}, [active]);

	const filters = [{ id: "all", name: "All", n: data.items.length }, ...data.types.filter((t) => counts.get(t.id)).map((t) => ({ id: t.id, name: t.name, n: counts.get(t.id) ?? 0 }))];

	const onKey = (e: KeyboardEvent<HTMLElement>): void => {
		e.stopPropagation();
		if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			if (flat.length) setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + flat.length) % flat.length);
		} else if (e.key === "Enter") {
			e.preventDefault();
			if (flat[active]) onPick(flat[active].id);
		} else if (e.key === "Escape") {
			e.preventDefault();
			onClose();
		} else if (e.key === "Tab" && !e.shiftKey && e.target === input.current) {
			e.preventDefault();
			const i = filters.findIndex((f) => f.id === filter);
			setFilter(filters[(i + 1) % filters.length].id);
		}
	};

	let index = -1;
	return (
		<div className="sm-pick" role="dialog" aria-label="Link to a Strata Links item" onKeyDown={onKey}>
			<div className="sm-pick-search">
				<Icon name="search" size={14} className="sm-pick-search-ic" />
				<input ref={input} type="text" value={query} placeholder="Search people, projects, accounts…" aria-label="Search items" aria-controls="sm-pick-list" aria-activedescendant={flat[active] ? `sm-pick-${flat[active].id}` : undefined} role="combobox" aria-expanded="true" spellCheck={false} onChange={(e) => setQuery(e.target.value)} />
				{query && (
					<button type="button" className="sm-pick-clear" aria-label="Clear search" onMouseDown={(e) => e.preventDefault()} onClick={() => { setQuery(""); input.current?.focus(); }}>
						<Icon name="x" size={11} />
					</button>
				)}
			</div>
			{filters.length > 2 && (
				<div className="sm-pick-filters" role="tablist" aria-label="Tables">
					{filters.map((f) => (
						<button key={f.id} type="button" role="tab" aria-selected={filter === f.id} className={cls("sm-pick-filter", filter === f.id && "is-on")} onMouseDown={(e) => e.preventDefault()} onClick={() => setFilter(f.id)}>
							{f.name}
							<span className="sm-pick-n">{f.n}</span>
						</button>
					))}
				</div>
			)}
			<div ref={list} id="sm-pick-list" className="sm-pick-list" role="listbox" aria-label="Items">
				{flat.length === 0 && (
					<div className="sm-pick-empty">
						<Icon name="search-x" size={18} />
						<span>{data.items.length ? `No item matches “${query}”.` : "No items in Strata Links yet."}</span>
					</div>
				)}
				{sections.map((s) => (
					<Fragment key={s.title}>
						<div className="sm-pick-section" role="presentation">{s.title}</div>
						{s.items.map((it) => {
							index++;
							const i = index;
							const on = it.id === current;
							return (
								<div key={it.id} id={`sm-pick-${it.id}`} data-index={i} role="option" aria-selected={i === active} className={cls("sm-pick-row", i === active && "is-active", on && "is-current")} onMouseMove={() => i !== active && setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(it.id)}>
									<ItemMark v={it.visual} size={26} />
									<span className="sm-pick-text">
										<span className="sm-pick-name"><Highlight text={it.name} query={query} /></span>
										<span className="sm-pick-meta">{it.visual.typeName}{it.meta ? ` · ${it.meta}` : ""}</span>
									</span>
									{on ? <Icon name="check" size={14} className="sm-pick-check" /> : <span className="sm-pick-enter" aria-hidden="true">↵</span>}
								</div>
							);
						})}
					</Fragment>
				))}
				{total > flat.length && <div className="sm-pick-more">{total - flat.length} more — keep typing to narrow down</div>}
			</div>
			<div className="sm-pick-foot" aria-hidden="true">
				<span><kbd>↑</kbd><kbd>↓</kbd> move</span>
				<span><kbd>↵</kbd> link</span>
				{filters.length > 2 && <span><kbd>Tab</kbd> table</span>}
				<span><kbd>Esc</kbd> close</span>
			</div>
		</div>
	);
}
