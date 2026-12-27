import type { PlacedByCount } from "../../interfaces/CellCount";
import Person from "../presence/Person";
import "./CellCountPanel.css";

// Who placed how many of the dots - only shared counts record it.
function CountedBy({ people }: { people: PlacedByCount[] }) {
	return (
		<span className="cc-chips">
			{people.map(({ userId, name, count }) => (
				<Person key={userId} as="span" userId={userId} name={name} className="cc-chip" title={userId}>
					{name} <span className="pn-num">{count}</span>
				</Person>
			))}
		</span>
	);
}

// Each colour and how many dots it has.
function ColourCounts({ colours }: { colours: { colour: string; count: number }[] }) {
	return (
		<span className="cc-chips">
			{colours.map(({ colour, count }) => (
				<span key={colour} className="cc-chip">
					<span className="cc-dot" style={{ background: colour }} />
					<span className="pn-num">{count}</span>
				</span>
			))}
		</span>
	);
}

export { ColourCounts };
export default CountedBy;
