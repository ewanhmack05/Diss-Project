import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { useRealtimeContext } from "../../context/RealtimeContext";
import { SharedFields, showInBox, type BoxChar, type FieldChange } from "./sharedFields";

type FieldElement = HTMLInputElement | HTMLTextAreaElement;

interface FieldProps {
	value: string;
	onChange: (event: ChangeEvent<FieldElement>) => void;
	ref: (element: FieldElement | null) => void;
}

// Text fields shared through the hub under `docId`. Starts from `initial`
// (the saved values) and falls back to plain local editing when realtime
// is off or down. onChange fires for every change, yours or anyone's.
// `fields` must be a constant, or the doc is rebuilt every render.
function useSharedFields<F extends string>(
	docId: string,
	fields: readonly F[],
	initial: Record<F, string>,
	onChange?: (values: Record<F, string>, change: FieldChange<F>) => void,
	// What's in each box to begin with.
	onOpen?: (field: F, chars: BoxChar[]) => void,
) {
	const { me, openDoc, sendDocUpdate, closeDoc, onDocUpdate, onDocEditors, openFields } = useRealtimeContext();
	const [shared, setShared] = useState<SharedFields<F> | null>(null);
	const [values, setValues] = useState(initial);
	const [editors, setEditors] = useState<string[]>([]);
	const elementsRef = useRef<Partial<Record<F, FieldElement | null>>>({});
	const initialRef = useRef(initial);
	const onChangeRef = useRef(onChange);
	const onOpenRef = useRef(onOpen);
	useEffect(() => {
		onChangeRef.current = onChange;
		onOpenRef.current = onOpen;
	});

	// Made in an effect, not during render, so a dev-mode double mount
	// doesn't leave a destroyed doc behind.
	// While it's open, a put back by you goes straight into it (see
	// usePutText).
	useEffect(() => {
		const next = new SharedFields(fields, initialRef.current);
		const unsubscribe = next.subscribe((change) => {
			const element = elementsRef.current[change.field];
			if (element) showInBox(element, next.get(change.field), change.delta, element === document.activeElement);
			const current = next.values();
			setValues(current);
			onChangeRef.current?.(current, change);
		});
		for (const field of fields) onOpenRef.current?.(field, next.chars(field));
		setShared(next);
		setValues(next.values());
		const open = { put: (field: string, value: string, was: string) => next.put(field as F, value, was) };
		openFields.set(docId, open);
		return () => {
			if (openFields.get(docId) === open) openFields.delete(docId);
			unsubscribe();
			next.dispose();
		};
	}, [docId, fields, openFields]);

	// (Re)join the shared copy each time we're (re)connected to the hub.
	useEffect(() => {
		if (!shared || !me) return;
		const offUpdate = onDocUpdate((id, update) => {
			if (id === docId) shared.receive(update);
		});
		const connect = () =>
			shared.connect({ open: (seed) => openDoc(docId, seed), send: (update) => sendDocUpdate(docId, update) }).then((state) => {
				if (state) setEditors(state.editors);
			});
		const offEditors = onDocEditors((id, list) => {
			if (id !== docId) return;
			setEditors(list);
			// Only watching, and nobody who can edit had it open until now.
			if (list.length > 0 && !shared.connected) void connect();
		});
		void connect();
		return () => {
			offUpdate();
			offEditors();
			shared.disconnect();
			closeDoc(docId);
			setEditors([]);
		};
	}, [shared, me, docId, openDoc, sendDocUpdate, closeDoc, onDocUpdate, onDocEditors]);

	const fieldProps = useCallback(
		(field: F): FieldProps => ({
			// Not values, which can be a render behind what's in the box.
			value: shared ? shared.get(field) : values[field],
			onChange: (event) => shared?.set(field, event.target.value, event.target.selectionStart ?? undefined),
			ref: (element) => {
				elementsRef.current[field] = element;
			},
		}),
		[values, shared],
	);

	const put = useCallback((field: F, value: string) => shared?.put(field, value), [shared]);

	// Connection ids of everyone with this doc open, you included.
	return { values, editors, fieldProps, put };
}

export { useSharedFields };
