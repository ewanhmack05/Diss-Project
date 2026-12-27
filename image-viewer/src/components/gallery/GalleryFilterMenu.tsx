import { Chip, EitherPicker, FilterSection, FilterSheet } from "../saved/FilterSheet";
import { toggled, type Either } from "../saved/filters";
import { chipMenuItems, filterButtonMenuItems } from "../saved/filterMenus";
import { NO_GALLERY_FILTERS, UNKNOWN_KIND, activeGalleryFilterCount, type Facet, type GalleryFacets, type GalleryFilters } from "./galleryFilters";

const KIND_LABEL: Record<string, string> = { brightfield: "Brightfield", fluorescence: "Fluorescence", [UNKNOWN_KIND]: "Not stated" };

const STACK_CHOICES: [Either, string][] = [
	["any", "Any"],
	["yes", "Z-stacks"],
	["no", "Flat"],
];

interface FacetChipsProps<T> {
	facets: Facet<T>[];
	picked: T[];
	onChange: (picked: T[]) => void;
	nameOf?: (value: T) => string;
	// The one set apart a little, like Not stated.
	plain?: T;
}

// A section's chips, each with how many slides it covers.
function FacetChips<T extends string | number>({ facets, picked, onChange, nameOf = String, plain }: FacetChipsProps<T>) {
	const all = facets.map(({ value }) => value);
	return (
		<div className="saved-filter-chips">
			{facets.map(({ value, count }) => (
				<Chip
					key={value}
					className={value === plain ? "saved-filter-chip--plain" : ""}
					on={picked.includes(value)}
					onClick={() => onChange(toggled(picked, value))}
					menu={{ name: nameOf(value), items: chipMenuItems(value, all, picked, onChange) }}
				>
					{nameOf(value)}
					<span className="saved-filter-count">{count.toLocaleString()}</span>
				</Chip>
			))}
		</div>
	);
}

interface GalleryFilterMenuProps {
	filters: GalleryFilters;
	onChange: (filters: GalleryFilters) => void;
	// Something's in the search box, which the button's menu can clear too.
	searching: boolean;
	onClearAll: () => void;
	facets: GalleryFacets;
	// Couldn't reach annotation-store - collections can't be filtered on.
	collectionsUnknown: boolean;
	// Why there are no tag chips, when there aren't - loading, couldn't load,
	// none yet, or a guest (who doesn't get tags).
	tagsNote: string | null;
}

// The gallery's Filter button and sheet, laid out like the Saved lists' -
// tags, kind, z-stack or not, objective, channels, collections and whether
// anyone's on it now. Counts are over every slide.
function GalleryFilterMenu({ filters, onChange, searching, onClearAll, facets, collectionsUnknown, tagsNote }: GalleryFilterMenuProps) {
	const set = (patch: Partial<GalleryFilters>) => onChange({ ...filters, ...patch });
	const active = activeGalleryFilterCount(filters);
	const onClear = () => onChange(NO_GALLERY_FILTERS);
	return (
		<FilterSheet active={active} onClear={onClear} menu={filterButtonMenuItems({ active, onClear, onClearAll: searching ? onClearAll : undefined })}>
			<FilterSection title="Tags">
				{facets.tags.length === 0 ? (
					<p className="saved-filter-empty">{tagsNote ?? "No slide here has a tag yet. Select slides to tag them."}</p>
				) : (
					<FacetChips facets={facets.tags} picked={filters.tags} onChange={(tags) => set({ tags })} />
				)}
			</FilterSection>

			<FilterSection title="Kind">
				<FacetChips facets={facets.kinds} picked={filters.kinds} onChange={(kinds) => set({ kinds })} nameOf={(kind) => KIND_LABEL[kind] ?? kind} plain={UNKNOWN_KIND} />
			</FilterSection>

			<FilterSection title="Z-stack">
				{facets.zStacks === 0 && filters.stacks === "any" ? (
					<p className="saved-filter-empty">No z-stacks on this tile server.</p>
				) : (
					<EitherPicker label="Z-stack" choices={STACK_CHOICES} value={filters.stacks} onChange={(value) => set({ stacks: value })} />
				)}
			</FilterSection>

			{facets.objectives.length > 0 && (
				<FilterSection title="Objective">
					<FacetChips facets={facets.objectives} picked={filters.objectives} onChange={(objectives) => set({ objectives })} nameOf={(power) => `x${Number(power.toFixed(1))}`} />
				</FilterSection>
			)}

			{facets.channels.length > 0 && (
				<FilterSection title="Channel">
					<FacetChips facets={facets.channels} picked={filters.channels} onChange={(channels) => set({ channels })} />
				</FilterSection>
			)}

			<FilterSection title="Collections">
				{collectionsUnknown ? (
					<p className="saved-filter-empty">Couldn't load collections.</p>
				) : (
					<EitherPicker label="Collections" value={filters.collections} onChange={(value) => set({ collections: value })} />
				)}
			</FilterSection>

			<FilterSection title="People on it now">
				<EitherPicker label="People on it now" value={filters.working} onChange={(value) => set({ working: value })} />
			</FilterSection>
		</FilterSheet>
	);
}

export default GalleryFilterMenu;
