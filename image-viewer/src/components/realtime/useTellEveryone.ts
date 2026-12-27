import { useCollectionContext } from "../../context/CollectionContext";
import { useRealtimeContext } from "../../context/RealtimeContext";

// Tells everyone else in the session to fetch it again - after a role
// change, someone being taken out, or the session ending.
function useTellEveryone() {
	const { sendOp } = useRealtimeContext();
	const { session } = useCollectionContext();
	return () => {
		if (session) sendOp({ kind: "update", entity: "collection", id: session.collectionId });
	};
}

export { useTellEveryone };
