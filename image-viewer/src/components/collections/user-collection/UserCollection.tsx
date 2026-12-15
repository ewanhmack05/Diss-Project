import { useState } from "react";
import { useCollectionContext, type Collection } from "../../../context/CollectionContext";
import { useEmitEvent } from "../../../context/EventContext";
import { useMessagingContext } from "../../../context/MessagingContext";
import type { MenuItem } from "../../panel/MoreMenu";
import userSvg from "../../../icons/user.svg?raw";
import CollectionRow from "../CollectionRow";
import UserCollectionForm from "./UserCollectionForm";

interface UserCollectionProps {
	collection: Collection;
	here: boolean;
	onExport: () => void;
	onImport: () => void;
}

// Your own collection on this slide - what's in it, whether others can
// look at it, and getting things in and out as GeoJSON.
function UserCollection({ collection, here, onExport, onImport }: UserCollectionProps) {
	const { leaveSession: showMine, setShared, renameCollection } = useCollectionContext();
	const emit = useEmitEvent();
	const { status: messaging, sendToSomeone } = useMessagingContext();
	const [sharing, setSharing] = useState(false);
	const [renaming, setRenaming] = useState(false);

	const toggleShared = (shared: boolean) => {
		setSharing(true);
		setShared(shared)
			.catch(() => emit("collection:error"))
			.finally(() => setSharing(false));
	};

	const menu: MenuItem[] = [
		{ label: "Rename", onSelect: () => setRenaming(true) },
		{ label: "Export", onSelect: onExport },
		...(messaging !== "off"
			? [
					{
						label: "Send",
						onSelect: () =>
							sendToSomeone({
								label: `the whole of ${collection.collectionName}`,
								pick: { kind: "collection" as const, collectionId: collection.collectionId },
							}),
					},
				]
			: []),
		{ label: "Import", onSelect: onImport },
	];

	return (
		<ul className="co-list">
			<CollectionRow
				collection={collection}
				glyph={userSvg}
				about={collection.shared ? "Shared - anyone signed in can view it" : "Only you can see it"}
				here={here}
				go={here ? undefined : { label: "Show", onClick: showMine }}
				menu={menu}
				editor={
					renaming ? (
						<UserCollectionForm
							collection={collection}
							onRename={(name) => renameCollection(collection.collectionId, name)}
							onDone={() => setRenaming(false)}
						/>
					) : undefined
				}
			>
				<label className="co-share">
					<input type="checkbox" checked={collection.shared} disabled={sharing} onChange={(e) => toggleShared(e.target.checked)} />
					Let others view it
					{collection.shared && <span className="pn-meta">read-only</span>}
				</label>
			</CollectionRow>
		</ul>
	);
}

export default UserCollection;
