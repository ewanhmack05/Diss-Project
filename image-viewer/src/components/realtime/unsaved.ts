import type { ToastOptions } from "../../context/ToastContext";

interface Unsaved {
	name: string;
	// The store said you can't change anything in there.
	viewOnly: boolean;
	retry: () => void;
	// Missing when it was for your own collection, or you haven't got one.
	saveToOwn?: () => void;
}

// Something new that couldn't be saved. It's off the map, but stays here until
// you've said what to do with it - a count can be hours of work.
function unsavedToast({ name, viewOnly, retry, saveToOwn }: Unsaved): { message: string; options: ToastOptions } {
	const toOwn = saveToOwn ? [{ label: "Save to my own collection", primary: viewOnly, onClick: saveToOwn }] : [];
	const again = { label: "Try again", primary: !viewOnly || !saveToOwn, onClick: retry };
	return {
		message: viewOnly ? `You can only look in here now, so ${name} wasn't saved` : `Couldn't save ${name}`,
		options: { duration: null, actions: [...(viewOnly ? [...toOwn, again] : [again, ...toOwn]), { label: "Discard" }] },
	};
}

export { unsavedToast };
