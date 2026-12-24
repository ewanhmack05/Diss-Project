import { useRealtimeContext } from "../../context/RealtimeContext";
import Person from "../presence/Person";
import "./EditingWith.css";

interface EditingWithProps {
	// Connection ids with the doc open, from useSharedFields.
	editors: string[];
	// Right-click menus on their names.
	menus?: boolean;
}

// Everyone else who has the same edit form open. Renders nothing when it's
// just you.
function EditingWith({ editors, menus = false }: EditingWithProps) {
	const { others } = useRealtimeContext();
	const coEditors = others.filter((participant) => editors.includes(participant.connectionId));
	if (coEditors.length === 0) return null;

	return (
		<ul className="editing-with" aria-label="Also editing">
			{coEditors.map((participant) => (
				<Person
					key={participant.connectionId}
					userId={menus ? participant.userId : undefined}
					name={participant.displayName}
					className="editing-with-person"
				>
					<span className="editing-with-dot" style={{ backgroundColor: participant.colour }} />
					{participant.displayName}
				</Person>
			))}
		</ul>
	);
}

export default EditingWith;
