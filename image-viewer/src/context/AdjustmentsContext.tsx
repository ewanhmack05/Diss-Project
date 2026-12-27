import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { ImageAdjustmentPreset } from "../interfaces/ImageAdjustment";
import {
	DEFAULT_ADJUSTMENTS,
	newPreset,
	parseAdjustments,
	serializeAdjustments,
	withUpdatedAdjustments,
	type ImageAdjustmentValues,
} from "../components/adjustments/adjustments";
import { deleteStillThere, failedStatus } from "../components/realtime/failedSave";
import { isPresetsOp, isRollbackOp, presetsOp } from "../components/realtime/realtime";
import { useRealtimeContext } from "./RealtimeContext";
import { useImageViewerContext } from "./ImageViewerContext";
import { useToastContext } from "./ToastContext";
import { useEmitEvent } from "./EventContext";
import { useCollectionContext } from "./CollectionContext";
import { useAuthContext } from "./AuthContext";

type Status = "loading" | "ready" | "error";

interface AdjustmentsContextValue {
	values: ImageAdjustmentValues;
	setValues: (values: ImageAdjustmentValues) => void;
	resetValues: () => void;
	// Your own, on every slide. None for a guest.
	presets: ImageAdjustmentPreset[];
	status: Status;
	// Shared with the session you're in, for anyone in it to apply.
	sessionPresets: ImageAdjustmentPreset[];
	// Saved to this image by anyone, for anyone who opens it.
	imagePresets: ImageAdjustmentPreset[];
	savePreset: (name: string) => void;
	// Loads its values onto your sliders - nobody else's change.
	applyPreset: (preset: ImageAdjustmentPreset) => void;
	updatePreset: (preset: ImageAdjustmentPreset) => void;
	// Keeps its own sliders.
	renamePreset: (preset: ImageAdjustmentPreset, name: string) => void;
	deletePreset: (preset: ImageAdjustmentPreset) => void;
	// Puts a copy in the session, so changing yours later doesn't change theirs.
	sharePreset: (preset: ImageAdjustmentPreset) => void;
	// Puts a copy in your own.
	savePresetToYours: (preset: ImageAdjustmentPreset) => void;
	// Puts a copy on this image. Only yours to change after.
	savePresetToImage: (preset: ImageAdjustmentPreset) => void;
	reload: () => void;
}

const AdjustmentsContext = createContext<AdjustmentsContextValue | null>(null);

interface AdjustmentsContextProviderProps {
	baseUrl: string;
	children: ReactNode;
}

const byName = (a: ImageAdjustmentPreset, b: ImageAdjustmentPreset) => a.adjustmentName.localeCompare(b.adjustmentName);
const pathFor = (preset: ImageAdjustmentPreset) => (preset.collectionId ? "/imageadjustments" : "/userpresets");

function AdjustmentsContextProvider({ baseUrl, children }: AdjustmentsContextProviderProps) {
	const emit = useEmitEvent();
	const { addToast } = useToastContext();
	const { session } = useCollectionContext();
	const sessionId = session?.collectionId ?? null;
	const { authFetch, user } = useAuthContext();
	const { sendOp, onOp, onCatchUp } = useRealtimeContext();
	const { slideId } = useImageViewerContext().source;

	const [values, setValues] = useState<ImageAdjustmentValues>({ ...DEFAULT_ADJUSTMENTS });
	const [presets, setPresets] = useState<ImageAdjustmentPreset[]>([]);
	const [sessionPresets, setSessionPresets] = useState<ImageAdjustmentPreset[]>([]);
	const [imagePresets, setImagePresets] = useState<ImageAdjustmentPreset[]>([]);
	const [status, setStatus] = useState<Status>("loading");
	const [reloads, setReloads] = useState(0);
	const reload = useCallback(() => setReloads((current) => current + 1), []);

	const resetValues = () => setValues({ ...DEFAULT_ADJUSTMENTS });

	const load = useCallback(
		async (path: string) => {
			const response = await authFetch(`${baseUrl}${path}`);
			if (!response.ok) throw new Error(String(response.status));
			return ((await response.json()) as ImageAdjustmentPreset[]).sort(byName);
		},
		[authFetch, baseUrl],
	);

	useEffect(() => {
		if (user.guest) return;
		let cancelled = false;
		load("/userpresets")
			.then((loaded) => {
				if (cancelled) return;
				setPresets(loaded);
				setStatus("ready");
			})
			.catch(() => {
				if (cancelled) return;
				setStatus("error");
				emit("imageadjustments:load-error");
			});
		return () => {
			cancelled = true;
		};
	}, [load, user.guest, reloads, emit]);

	useEffect(() => setSessionPresets([]), [sessionId]);
	useEffect(() => {
		if (sessionId === null) return;
		let cancelled = false;
		load(`/imageadjustments?collectionId=${encodeURIComponent(sessionId)}`)
			.then((loaded) => {
				if (!cancelled) setSessionPresets(loaded);
			})
			.catch(() => {
				if (!cancelled) emit("imageadjustments:load-error");
			});
		return () => {
			cancelled = true;
		};
	}, [load, sessionId, reloads, emit]);

	useEffect(() => setImagePresets([]), [slideId]);
	useEffect(() => {
		let cancelled = false;
		load(`/slidepresets?slideId=${encodeURIComponent(slideId)}`)
			.then((loaded) => {
				if (!cancelled) setImagePresets(loaded);
			})
			.catch(() => {
				if (!cancelled) emit("imageadjustments:load-error");
			});
		return () => {
			cancelled = true;
		};
	}, [load, slideId, reloads, emit]);

	useEffect(() => onCatchUp(reload), [onCatchUp, reload]);
	useEffect(
		() =>
			onOp(({ op }) => {
				if (isPresetsOp(op) || isRollbackOp(op)) reload();
			}),
		[onOp, reload],
	);

	const send = async (method: string, path: string, body?: ImageAdjustmentPreset) => {
		const response = await authFetch(`${baseUrl}${path}`, {
			method,
			headers: body && { "Content-Type": "application/json" },
			body: body && JSON.stringify(body),
		});
		if (!response.ok) throw new Error(String(response.status));
	};

	// Writes are optimistic, same as AnnotationStoreContext - shown straight
	// away, and put back with a toast if annotation-store turns them down.
	const listOf = (preset: ImageAdjustmentPreset) => (preset.collectionId ? setSessionPresets : preset.slideId ? setImagePresets : setPresets);
	const show = (preset: ImageAdjustmentPreset) =>
		listOf(preset)((current) => [...current.filter((p) => p.imageAdjustmentId !== preset.imageAdjustmentId), preset].sort(byName));
	const hide = (preset: ImageAdjustmentPreset) => listOf(preset)((current) => current.filter((p) => p.imageAdjustmentId !== preset.imageAdjustmentId));
	// Everyone else asks the store for them again, so only once it's saved. So do
	// we, in case theirs made us load the list before ours was in it.
	const saved = (preset: ImageAdjustmentPreset) => {
		if (!preset.collectionId && !preset.slideId) return;
		const room = preset.collectionId ?? sessionId;
		if (room) sendOp(presetsOp(room));
		reload();
	};

	const add = (preset: ImageAdjustmentPreset, event: string) => {
		show(preset);
		send("POST", pathFor(preset), preset)
			.then(() => {
				emit(event, preset);
				saved(preset);
			})
			.catch(() => {
				hide(preset);
				emit(`${event}:error`, preset);
			});
	};

	const savePreset = (name: string) =>
		add(newPreset({ adjustmentName: name, adjustments: serializeAdjustments(values) }), "imageadjustment:created");

	const savePresetToYours = (preset: ImageAdjustmentPreset) => add(newPreset(preset), "imageadjustment:created");

	const sharePreset = (preset: ImageAdjustmentPreset) => {
		if (sessionId === null) return;
		add({ ...newPreset(preset), collectionId: sessionId }, "imageadjustment:shared");
	};

	const savePresetToImage = (preset: ImageAdjustmentPreset) => add({ ...newPreset(preset), slideId, userId: user.id }, "imageadjustment:on-image");

	const applyPreset = (preset: ImageAdjustmentPreset) => setValues(parseAdjustments(preset.adjustments));

	const change = (preset: ImageAdjustmentPreset, updated: ImageAdjustmentPreset, event: string) => {
		show(updated);
		send("PUT", `${pathFor(preset)}/${preset.imageAdjustmentId}`, updated)
			.then(() => {
				emit(event, updated);
				saved(updated);
			})
			.catch(() => {
				show(preset);
				emit(`${event}:error`, updated);
			});
	};

	// "Overwrite this preset with what's on the sliders now."
	const updatePreset = (preset: ImageAdjustmentPreset) => change(preset, withUpdatedAdjustments(preset, values), "imageadjustment:updated");

	const renamePreset = (preset: ImageAdjustmentPreset, name: string) => change(preset, { ...preset, adjustmentName: name }, "imageadjustment:renamed");

	const deletePreset = (preset: ImageAdjustmentPreset) => {
		hide(preset);
		send("DELETE", `${pathFor(preset)}/${preset.imageAdjustmentId}`)
			.catch((error: unknown) => {
				if (deleteStillThere(failedStatus(error))) throw error;
			})
			.then(() => {
				emit("imageadjustment:deleted", { id: preset.imageAdjustmentId });
				// Your own have no history to get it back from. A shared one does, but
				// this is quicker.
				addToast("Preset deleted", "success", { actions: [{ label: "Undo", primary: true, onClick: () => add(preset, "imageadjustment:created") }] });
				saved(preset);
			})
			.catch(() => {
				show(preset);
				emit("imageadjustment:deleted:error", { id: preset.imageAdjustmentId });
			});
	};

	return (
		<AdjustmentsContext.Provider
			value={{
				values,
				setValues,
				resetValues,
				presets,
				status,
				sessionPresets,
				imagePresets,
				savePreset,
				applyPreset,
				updatePreset,
				renamePreset,
				deletePreset,
				sharePreset,
				savePresetToYours,
				savePresetToImage,
				reload,
			}}
		>
			{children}
		</AdjustmentsContext.Provider>
	);
}

function useAdjustmentsContext(): AdjustmentsContextValue {
	const context = useContext(AdjustmentsContext);
	if (!context) {
		throw new Error("useAdjustmentsContext must be used within an AdjustmentsContextProvider");
	}
	return context;
}

export { AdjustmentsContextProvider, useAdjustmentsContext };
export type { AdjustmentsContextValue };
