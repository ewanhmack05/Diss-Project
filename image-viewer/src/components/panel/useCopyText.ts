import { useCallback } from "react";
import { useToastContext } from "../../context/ToastContext";

// Copies some text and says so - what is named as it reads after "Copied",
// like "the link to Kidney 01".
function useCopyText() {
	const { addToast } = useToastContext();
	return useCallback(
		(text: string, what: string) => {
			// No clipboard without https or localhost.
			Promise.resolve(navigator.clipboard?.writeText(text).then(() => true))
				.catch(() => false)
				.then((copied) => addToast(copied ? `Copied ${what}` : `Couldn't copy ${what}`, copied ? "success" : "error"));
		},
		[addToast],
	);
}

export { useCopyText };
