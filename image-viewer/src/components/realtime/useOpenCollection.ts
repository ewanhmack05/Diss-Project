import { useCallback, useEffect, useRef } from "react";
import { useCollectionContext } from "../../context/CollectionContext";
import { useRealtimeContext } from "../../context/RealtimeContext";
import type { AnnotationOp } from "./realtime";

// Tells the room about a change to one collection, but not once another's open -
// the room you're in goes with it, and what's being told isn't theirs.
function onlyWhileOpen(openNow: () => string | null, collectionId: string | null, send: (op: AnnotationOp) => void) {
	return (op: AnnotationOp) => {
		if (openNow() === collectionId) send(op);
	};
}

// For what finishes after a wait, like a save or an undo, when you may have moved
// to another collection by then. sendOp is for the one that's open now, so
// keep hold of it from when you start.
function useOpenCollection() {
	const { collectionId } = useCollectionContext();
	const { sendOp } = useRealtimeContext();
	const ref = useRef(collectionId);
	useEffect(() => {
		ref.current = collectionId;
	}, [collectionId]);
	return {
		isOpen: useCallback((id: string | null) => ref.current === id, []),
		sendOp: onlyWhileOpen(() => ref.current, collectionId, sendOp),
		sendOpFor: (id: string | null) => onlyWhileOpen(() => ref.current, id, sendOp),
	};
}

export { onlyWhileOpen, useOpenCollection };
