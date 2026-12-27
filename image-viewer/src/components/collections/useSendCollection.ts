import type { Collection } from "../../context/CollectionContext";
import { useMessagingContext } from "../../context/MessagingContext";

// Sends a whole collection to someone. Null with messages off.
function useSendCollection(): ((collection: Collection) => void) | null {
	const { status, sendToSomeone } = useMessagingContext();
	if (status === "off") return null;
	return ({ collectionId, collectionName }) =>
		sendToSomeone({ label: `the whole of ${collectionName}`, pick: { kind: "collection", collectionId } });
}

export { useSendCollection };
