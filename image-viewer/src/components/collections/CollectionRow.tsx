import type { ReactNode } from "react";
import type { Collection } from "../../context/CollectionContext";
import { formatShortDate } from "../saved/savedDates";
import MoreMenu, { type MenuItem } from "../panel/MoreMenu";
import { RightClickRow } from "../panel/RightClickMenu";
import Icon from "../../icons/Icon";
import { censorText } from "../../textFilter";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// The outline of what's in a collection - for every row in the tab.
function contentsLine(collection: Collection): string {
	const parts = [plural(collection.annotationCount, "annotation", "annotations"), plural(collection.cellCountCount, "cell count", "cell counts")];
	if (collection.lastAdded) parts.push(`last added ${formatShortDate(collection.lastAdded)}`);
	return parts.join(" · ");
}

// The row's main click - moving to it, or opening it back up.
interface Go {
	label: string;
	onClick: () => void;
	accent?: boolean;
}

interface CollectionRowProps {
	collection: Collection;
	glyph: string;
	// Who it's from, or what it is - under the name.
	about: string;
	// When it started or ended, for a session - so two of the same name can
	// be told apart.
	when?: string;
	// The one the map is showing.
	here: boolean;
	go?: Go;
	menu: MenuItem[];
	// In place of the name, while it's being renamed.
	editor?: ReactNode;
	children?: ReactNode;
}

function CollectionRow({ collection, glyph, about, when, here, go, menu, editor, children }: CollectionRowProps) {
	const more = [when, contentsLine(collection)].filter(Boolean).join(" · ");
	const text = (
		<>
			<Icon svg={glyph} size={16} className="co-glyph" />
			<span className="co-row-text">
				{editor ?? (
					<span className="co-row-name">
						<span className="co-row-title">{censorText(collection.collectionName)}</span>
						{here && <span className="co-badge">Showing</span>}
					</span>
				)}
				<span className="pn-meta co-row-meta">{about}</span>
				<span className="pn-meta co-row-meta co-row-more">{more}</span>
			</span>
		</>
	);
	return (
		<li>
			<RightClickRow label={`Options for ${collection.collectionName}`} items={menu} className={`pn-row co-row${here ? " sel" : ""}`}>
				{editor || !go ? (
					<div className="pn-row-main co-row-still" title={more}>
						{text}
					</div>
				) : (
					<button type="button" className="pn-row-main" title={more} onClick={go.onClick}>
						{text}
						<span className={`co-go${go.accent ? " accent" : ""}`}>{go.label}</span>
					</button>
				)}
				{menu.length > 0 ? <MoreMenu label={`More for ${collection.collectionName}`} items={menu} /> : <span className="co-slot" />}
			</RightClickRow>
			{children}
		</li>
	);
}

export default CollectionRow;
export type { Go };
