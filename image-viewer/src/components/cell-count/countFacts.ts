import type { CellCount } from "../../interfaces/CellCount";
import { NamedColours } from "../annotation/Tools";
import { countSliceText } from "../depth/markers";
import { savedBy } from "../saved/savedBy";
import { formatLongDate } from "../saved/savedDates";
import { countSummary } from "./CellCountDots";

// One that's not saved yet has none of the last four.
type Counted = Pick<CellCount, "count" | "withRoi" | "dotSize" | "slice" | "dots" | "colourCounts" | "placedByCounts"> &
	Partial<Pick<CellCount, "notes" | "created" | "createdById" | "createdByName">>;

const colourName = (code: string) => NamedColours.find(({ colour }) => colour === code.toUpperCase())?.name ?? code.toUpperCase();

// Everything about a count as text, for pasting somewhere else - so your name
// rather than You, and a colour's name rather than a dot of it.
function countFacts(cellCount: Counted, groupName?: string): [string, string][] {
	const { colours, people } = countSummary(cellCount);
	const slice = countSliceText(cellCount);
	const by = savedBy(cellCount, "");
	const facts: [string, string | null | undefined][] = [
		["Count", String(cellCount.count)],
		["Colours", colours.map(({ colour, count }) => `${colourName(colour)} ${count}`).join(", ") || "Tally only, no dots"],
		["Dot size", colours.length > 0 ? `${cellCount.dotSize}px` : null],
		["Region", cellCount.withRoi ? "Region of interest box" : "None"],
		["Counted by", people.map(({ name, count }) => `${name} ${count}`).join(", ")],
		["Counted on", slice],
		["Group", groupName],
		["Notes", cellCount.notes],
		["Saved by", by],
		["Saved", cellCount.created && formatLongDate(cellCount.created)],
	];
	return facts.filter((fact): fact is [string, string] => !!fact[1]);
}

export { countFacts };
