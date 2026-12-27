import { useState } from "react";
import type { Collection } from "../../../context/CollectionContext";
import { useEmitEvent } from "../../../context/EventContext";

interface UserCollectionFormProps {
	collection: Collection;
	onRename: (name: string) => Promise<void>;
	onDone: () => void;
}

// Renaming your own collection or a session you host, in place of its name. Enter or clicking away
// saves, Escape doesn't.
function UserCollectionForm({ collection, onRename, onDone }: UserCollectionFormProps) {
	const emit = useEmitEvent();
	const [name, setName] = useState(collection.collectionName);

	const save = () => {
		onDone();
		const trimmed = name.trim();
		if (trimmed && trimmed !== collection.collectionName) onRename(trimmed).catch(() => emit("collection:error"));
	};

	return (
		<input
			className="pn-field co-rename"
			aria-label="Collection name"
			value={name}
			maxLength={64}
			autoFocus
			onChange={(e) => setName(e.target.value)}
			onBlur={save}
			onKeyDown={(e) => {
				if (e.key === "Enter") save();
				if (e.key === "Escape") onDone();
			}}
		/>
	);
}

export default UserCollectionForm;
