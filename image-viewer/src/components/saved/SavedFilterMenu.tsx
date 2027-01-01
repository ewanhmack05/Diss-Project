import type { ReactNode } from "react";
import { Chip, EitherPicker, FilterSection, FilterSheet } from "./FilterSheet";
import { NamedColours } from "../annotation/Tools";
import type { MenuItem } from "../panel/menuItems";
import { useRightClickMenu } from "../panel/RightClickMenu";
import { chipMenuItems, filterButtonMenuItems } from "./filterMenus";
import { CUSTOM_COLOUR, NO_FILTERS, NO_GROUP, PALETTE, activeFilterCount, coloursPicked, pickColours, toggled, type SavedFilters } from "./filters";
import type { SavedFacets } from "./useSavedFacets";
import { censorText } from "../../textFilter";

interface ShapeChoice {
	value: string;
	label: string;
	glyph: ReactNode;
}

// A kind of change and how many there are, for the History list.
interface KindChoice {
	kind: string;
	label: string;
	glyph: ReactNode;
	count: number;
}

// A group and how many are in it - the last one is "No group".
interface GroupChoice {
	id: string;
	name: string;
	count: number;
}

interface SavedFilterMenuProps {
	filters: SavedFilters;
	onChange: (filters: SavedFilters) => void;
	// From useSavedFacets - null while it loads.
	facets: SavedFacets | null;
	myId: string;
	// What this list can be filtered by beyond people, notes and dates -
	// annotations have shapes and colours, cell counts a region of interest.
	shapes?: ShapeChoice[];
	colours?: boolean;
	// Annotations only - the collection's groups. Left out, there's no section.
	groups?: GroupChoice[];
	roi?: boolean;
	// The History list only - kinds of change. Left out, there's no section.
	kinds?: KindChoice[];
	// What the people and the dates are of - "Saved by" and "Saved" unless
	// said otherwise.
	peopleTitle?: string;
	whenTitle?: string;
	// The History list has no notes to filter on.
	notes?: boolean;
	// Right-click menus on the button, and on the people, shapes, colours and groups.
	menus?: boolean;
}

interface ColourSwatchProps {
	on: boolean;
	count: number;
	// Left out for custom colours.
	colour?: string;
	label: string;
	title: string;
	onClick: () => void;
	menu?: { name: string; items: MenuItem[] };
}

function ColourSwatch({ on, count, colour, label, title, onClick, menu }: ColourSwatchProps) {
	const { onContextMenu, popup, isOpen } = useRightClickMenu(`Options for ${menu?.name}`, menu?.items);
	return (
		<>
			<button
				type="button"
				// menu-open keeps the sheet up while its menu's used - see FilterSheet.
				className={`saved-filter-swatch${colour ? "" : " saved-filter-swatch--custom"}${on ? " saved-filter-swatch--on" : ""}${count === 0 ? " saved-filter-swatch--unused" : ""}${isOpen ? " menu-open" : ""}`}
				style={colour ? { backgroundColor: colour } : undefined}
				aria-pressed={on}
				aria-label={label}
				title={title}
				onClick={onClick}
				onContextMenu={onContextMenu}
			/>
			{popup}
		</>
	);
}

// The Filter button beside a Saved list's search box, and the sheet it
// opens (see FilterSheet) - who saved it, shape, colour, notes, region of
// interest and when.
function SavedFilterMenu({
	filters,
	onChange,
	facets,
	myId,
	shapes,
	colours,
	groups,
	roi,
	kinds,
	peopleTitle = "Saved by",
	whenTitle = "Saved",
	notes = true,
	menus = false,
}: SavedFilterMenuProps) {
	const set = (patch: Partial<SavedFilters>) => onChange({ ...filters, ...patch });
	const active = activeFilterCount(filters);
	const onClear = () => onChange(NO_FILTERS);
	const onlyMine = filters.createdBy.length === 1 && filters.createdBy[0] === myId;
	const buttonMenu = () =>
		filterButtonMenuItems({ active, onClear, mine: myId ? { on: onlyMine, onToggle: () => set({ createdBy: onlyMine ? [] : [myId] }) } : undefined });
	const chipMenu = (name: string, value: string, all: string[], picked: string[], onPicked: (picked: string[]) => void) =>
		menus ? { name, items: chipMenuItems(value, all, picked, onPicked) } : undefined;
	const colourMenu = (name: string, value: string) =>
		chipMenu(name, value, [...PALETTE, CUSTOM_COLOUR], coloursPicked(filters), (picked) => set(pickColours(picked)));

	const authors = facets?.authors ?? [];
	const me = authors.find((a) => a.id === myId);
	const people = [
		...(me ? [{ id: me.id, name: "You", count: me.count }] : []),
		...authors.filter((a) => a.id !== myId).map((a) => ({ ...a, name: a.name || "Unnamed" })),
		// Someone picked whose last save has since gone - still listed, so they
		// can be unpicked.
		...filters.createdBy.filter((id) => !authors.some((a) => a.id === id)).map((id) => ({ id, name: id === myId ? "You" : "Someone", count: 0 })),
	];
	const used = new Map((facets?.colours ?? []).map((c) => [c.colour, c.count]));
	const customCount = (facets?.colours ?? []).filter((c) => !PALETTE.includes(c.colour)).reduce((sum, c) => sum + c.count, 0);

	return (
		<FilterSheet active={active} onClear={onClear} menu={menus ? buttonMenu() : undefined}>
			<FilterSection title={peopleTitle}>
				{people.length === 0 ? (
					<p className="saved-filter-empty">{facets ? "Nobody yet." : "Loading..."}</p>
				) : (
					<div className="saved-filter-chips">
						{people.map((person) => (
							<Chip
								key={person.id}
								on={filters.createdBy.includes(person.id)}
								onClick={() => set({ createdBy: toggled(filters.createdBy, person.id) })}
								menu={chipMenu(person.name, person.id, people.map(({ id }) => id), filters.createdBy, (createdBy) => set({ createdBy }))}
							>
								{person.name}
								<span className="saved-filter-count">{person.count.toLocaleString()}</span>
							</Chip>
						))}
					</div>
				)}
			</FilterSection>

			{kinds && (
				<FilterSection title="Kind">
					<div className="saved-filter-chips">
						{kinds.map((choice) => (
							<Chip key={choice.kind} on={filters.kinds.includes(choice.kind)} onClick={() => set({ kinds: toggled(filters.kinds, choice.kind) })}>
								{choice.glyph}
								{choice.label}
								<span className="saved-filter-count">{choice.count.toLocaleString()}</span>
							</Chip>
						))}
					</div>
				</FilterSection>
			)}

			{shapes && (
				<FilterSection title="Shape">
					<div className="saved-filter-shapes">
						{shapes.map((shape) => (
							<Chip
								key={shape.value}
								label={shape.label}
								className="saved-filter-chip--icon"
								on={filters.shapes.includes(shape.value)}
								onClick={() => set({ shapes: toggled(filters.shapes, shape.value) })}
								menu={chipMenu(shape.label, shape.value, shapes.map(({ value }) => value), filters.shapes, (picked) => set({ shapes: picked }))}
							>
								{shape.glyph}
							</Chip>
						))}
					</div>
				</FilterSection>
			)}

			{colours && (
				<FilterSection title="Colour">
					<div className="saved-filter-swatches">
						{NamedColours.map(({ name, colour: shown }) => {
							const colour = shown.toLowerCase();
							const count = used.get(colour) ?? 0;
							return (
								<ColourSwatch
									key={colour}
									on={filters.colours.includes(colour)}
									count={count}
									colour={colour}
									label={`${shown}, ${count.toLocaleString()} saved`}
									title={`${shown} - ${count.toLocaleString()}`}
									onClick={() => set({ colours: toggled(filters.colours, colour) })}
									menu={colourMenu(name, colour)}
								/>
							);
						})}
						<ColourSwatch
							on={filters.customColour}
							count={customCount}
							label={`Custom colours, ${customCount.toLocaleString()} saved`}
							title={`Custom - anything not in the palette - ${customCount.toLocaleString()}`}
							onClick={() => set({ customColour: !filters.customColour })}
							menu={colourMenu("Custom colours", CUSTOM_COLOUR)}
						/>
					</div>
				</FilterSection>
			)}

			{groups && (
				<FilterSection title="Group">
					{groups.length === 1 ? (
						<p className="saved-filter-empty">No groups yet - make them on the Groups tab.</p>
					) : (
						<div className="saved-filter-chips">
							{groups.map((group) => (
								<Chip
									key={group.id}
									className={group.id === NO_GROUP ? "saved-filter-chip--plain" : ""}
									on={filters.groups.includes(group.id)}
									onClick={() => set({ groups: toggled(filters.groups, group.id) })}
									menu={chipMenu(group.name, group.id, groups.map(({ id }) => id), filters.groups, (picked) => set({ groups: picked }))}
								>
									{censorText(group.name)}
									<span className="saved-filter-count">{group.count.toLocaleString()}</span>
								</Chip>
							))}
						</div>
					)}
				</FilterSection>
			)}

			{notes && (
				<FilterSection title="Notes">
					<EitherPicker label="Notes" value={filters.notes} onChange={(value) => set({ notes: value })} />
				</FilterSection>
			)}

			{roi && (
				<FilterSection title="Region of interest">
					<EitherPicker label="Region of interest" value={filters.roi} onChange={(value) => set({ roi: value })} />
				</FilterSection>
			)}

			<FilterSection title={whenTitle}>
				<div className="saved-filter-dates">
					<label>
						From
						<input type="date" value={filters.from ?? ""} max={filters.to ?? undefined} onChange={(e) => set({ from: e.target.value || null })} />
					</label>
					<label>
						To
						<input type="date" value={filters.to ?? ""} min={filters.from ?? undefined} onChange={(e) => set({ to: e.target.value || null })} />
					</label>
				</div>
			</FilterSection>
		</FilterSheet>
	);
}

export default SavedFilterMenu;
