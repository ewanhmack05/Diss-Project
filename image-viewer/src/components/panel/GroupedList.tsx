import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePanelLayout } from "./PanelContext";
import MoreMenu, { type MenuItem } from "./MoreMenu";
import { RightClickRow, useRightClickMenu } from "./RightClickMenu";
import type { OpenGroups } from "./menuItems";
import Icon from "../../icons/Icon";
import { censorText } from "../../textFilter";
import chevronDownSvg from "../../icons/chevron-down.svg?raw";
import chevronRightSvg from "../../icons/chevron-right.svg?raw";
import eyeSvg from "../../icons/eye.svg?raw";
import eyeOffSvg from "../../icons/eye-off.svg?raw";
import locateSvg from "../../icons/locate.svg?raw";
import "./GroupedList.css";

// Where an open row's details go instead of under it - see SplitDetails.
const DetailsSlot = createContext<HTMLElement | null>(null);

// Docked along the top or bottom on its own, a list has room to show the open
// row's details in a column of their own, on the right. Anywhere else they
// open under the row.
function SplitDetails({ children }: { children: ReactNode }) {
	const wide = usePanelLayout() === "wide-full";
	const [slot, setSlot] = useState<HTMLElement | null>(null);
	if (!wide) return <>{children}</>;
	return (
		<div className="gl-split">
			<div className="gl-split-list">
				<DetailsSlot.Provider value={slot}>{children}</DetailsSlot.Provider>
			</div>
			<section ref={setSlot} className="pn-sec gl-split-details themed-scroll" aria-label="Details">
				<h3 className="pn-sec-h">Details</h3>
				<p className="pn-meta gl-split-empty">Open one to see it here</p>
			</section>
		</div>
	);
}

// The eye on a group or a row: on the map, or not. A reason greys it out.
interface Eye {
	on: boolean;
	onToggle: () => void;
	label: string;
	disabledReason?: string;
	// "view" is zoom to it and highlight it, not on or off the map.
	kind?: "view";
}

interface ListGroup {
	// null for the items in no group.
	id: string | null;
	name: string;
	colour: string | null;
	count: number;
	eye?: Eye;
	menu?: MenuItem[];
	// Only asked for while it's open.
	rows: () => ReactNode;
}

// The eye and more buttons sit in fixed slots, so they line up down the
// list whether a row has them or not.
function Slots({ eye, menu, menuLabel }: { eye?: Eye; menu?: MenuItem[]; menuLabel: string }) {
	return (
		<>
			{eye ? (
				<button
					type="button"
					className={`pn-ib${eye.on ? " on" : ""}`}
					aria-label={censorText(eye.label)}
					aria-pressed={eye.on}
					title={eye.disabledReason}
					disabled={!!eye.disabledReason}
					onClick={eye.onToggle}
				>
					<Icon svg={eye.kind === "view" ? locateSvg : eye.on ? eyeSvg : eyeOffSvg} size={16} />
				</button>
			) : (
				<span className="gl-slot" />
			)}
			{menu && menu.length > 0 ? <MoreMenu label={menuLabel} items={menu} /> : <span className="gl-slot" />}
		</>
	);
}

// A list's items under their groups, each group folding away. Shared by the
// saved annotations and saved cell counts, so both read the same.
interface GroupedListProps {
	groups: ListGroup[];
	label: string;
	// What someone's opened or folded themselves, by group id. Kept by the list
	// rather than in here, so it's the same after an edit form has been in its place.
	openGroups: OpenGroups;
	onOpenGroups: (openGroups: OpenGroups) => void;
	// How a group starts, before anyone's touched it.
	startOpen: boolean;
}

function GroupedList({ groups, label, openGroups, onOpenGroups, startOpen }: GroupedListProps) {
	return (
		<ul className="gl" aria-label={label}>
			{groups.map((group) => {
				const open = openGroups.get(group.id) ?? startOpen;
				return (
					<li key={group.id ?? ""} className="gl-group">
						<RightClickRow label={`Options for ${censorText(group.name)}`} items={group.menu} className="pn-row gl-group-h">
							<button type="button" className="pn-row-main" aria-expanded={open} onClick={() => onOpenGroups(new Map(openGroups).set(group.id, !open))}>
								<Icon svg={open ? chevronDownSvg : chevronRightSvg} size={10} className="gl-chevron" />
								<span className={`gl-swatch${group.id === null ? " loose" : ""}`} style={group.colour ? { background: group.colour } : undefined} />
								<span className="gl-group-name">{censorText(group.name)}</span>
								<span className="pn-count">{group.count}</span>
							</button>
							<Slots eye={group.eye} menu={group.menu} menuLabel={`More options for ${group.name}`} />
						</RightClickRow>
						{open && <ul className="gl-rows">{group.rows()}</ul>}
					</li>
				);
			})}
		</ul>
	);
}

interface ListRowProps {
	glyph: ReactNode;
	name: string;
	// One short line under the name.
	meta?: ReactNode;
	open: boolean;
	onOpen: () => void;
	// Picked for the bulk bar - only where the list has one.
	picked?: boolean;
	onPick?: () => void;
	eye?: Eye;
	menu?: MenuItem[];
	// Shown under the row while it's open - see ListDetails.
	children?: ReactNode;
	// Scrolls to the row, once for each new object.
	reveal?: object;
}

function ListRow({ glyph, name: typedName, meta, open, onOpen, picked, onPick, eye, menu, children, reveal }: ListRowProps) {
	const name = censorText(typedName);
	const rowRef = useRef<HTMLLIElement | null>(null);
	useEffect(() => {
		if (reveal) rowRef.current?.scrollIntoView({ block: "nearest" });
	}, [reveal]);
	const detailsId = useId();
	const slot = useContext(DetailsSlot);
	const details = open && children && (
		<div id={detailsId} className={`gl-details${slot ? " side" : ""}`}>
			{slot && <h4 className="gl-details-name">{name}</h4>}
			{children}
		</div>
	);
	return (
		<li ref={rowRef} className={`gl-row${open ? " open" : ""}`}>
			<RightClickRow label={`Options for ${name}`} items={menu} className={`pn-row${picked || open ? " sel" : ""}`}>
				{onPick && <input type="checkbox" className="gl-pick" checked={!!picked} onChange={onPick} aria-label={`Pick ${name}`} />}
				<button type="button" className={`pn-row-main${onPick ? " picks" : ""}`} aria-expanded={open} aria-controls={detailsId} onClick={onOpen}>
					<span className="gl-glyph">{glyph}</span>
					<span className="gl-text">
						<span className="gl-name">{name}</span>
						{meta && <span className="pn-meta gl-meta">{meta}</span>}
					</span>
				</button>
				<Slots eye={eye} menu={menu} menuLabel={`More options for ${name}`} />
			</RightClickRow>
			{details && (slot ? createPortal(details, slot) : details)}
		</li>
	);
}

interface ListDetailsProps {
	facts: [string, ReactNode][];
	actions?: ReactNode;
	// The facts' right-click menu. items hears which one was pointed at, by its
	// term - null between them.
	menu?: { label: string; items: (term: string | null) => MenuItem[] };
}

// Label and value pairs, then the row's buttons.
function ListDetails({ facts, actions, menu }: ListDetailsProps) {
	const { onContextMenu, popup } = useRightClickMenu(
		menu?.label ?? "",
		menu && ((target) => menu.items(target.closest(".gl-fact")?.querySelector("dt")?.textContent ?? null)),
	);
	return (
		<>
			<dl className="gl-facts" onContextMenu={onContextMenu}>
				{facts.map(([term, value]) => (
					<div key={term} className="gl-fact">
						<dt>{term}</dt>
						<dd>{typeof value === "string" ? censorText(value) : value}</dd>
					</div>
				))}
			</dl>
			{popup}
			{actions && <div className="gl-actions">{actions}</div>}
		</>
	);
}

export { GroupedList, ListRow, ListDetails, SplitDetails };
export type { ListGroup, OpenGroups, Eye };
