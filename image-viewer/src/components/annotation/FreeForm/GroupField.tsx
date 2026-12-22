import { useId } from "react";
import { useAnnotationGroupContext } from "../../../context/AnnotationGroupContext";
import { findGroup } from "../groupNamed";

interface GroupFieldProps {
	value: string;
	onChange: (name: string) => void;
	// Shown when there's no group with that name yet.
	newNote: string;
}

// A group's name, suggesting the ones there are.
function GroupField({ value, onChange, newNote }: GroupFieldProps) {
	const { groups } = useAnnotationGroupContext();
	const listId = useId();
	const isNew = value.trim() !== "" && !findGroup(groups, value);

	return (
		<label className="an-field">
			Group
			<input type="text" className="pn-field" list={listId} value={value} maxLength={64} placeholder="Optional" onChange={(e) => onChange(e.target.value)} />
			<datalist id={listId}>
				{groups.map((group) => (
					<option key={group.id} value={group.name} />
				))}
			</datalist>
			{isNew && <span className="pn-note">{newNote}</span>}
		</label>
	);
}

export default GroupField;
