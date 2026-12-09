import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { ImageAdjustmentPreset } from "../interfaces/ImageAdjustment";
import {
	DEFAULT_ADJUSTMENTS,
	parseAdjustments,
	serializeAdjustments,
	withUpdatedAdjustments,
	type ImageAdjustmentValues,
} from "../components/adjustments/adjustments";
import { useImageViewerContext } from "./ImageViewerContext";
import { deleteStillThere, failedStatus } from "../components/realtime/failedSave";
import { useEmitEvent } from "./EventContext";
import { useCollectionContext } from "./CollectionContext";
import { useAuthContext } from "./AuthContext";
import { newId } from "../newId";

type Status = "loading" | "ready" | "error";

interface AdjustmentsContextValue {
	values: ImageAdjustmentValues;
	setValues: (values: ImageAdjustmentValues) => void;
	resetValues: () => void;
	presets: ImageAdjustmentPreset[];
	status: Status;
	savePreset: (name: string) => void;
	applyPreset: (id: string) => void;
	updatePreset: (id: string) => void;
	deletePreset: (id: string) => void;
	// Put back by a restore. Presets are your own, so nobody else is told.
	addRestored: (presets: ImageAdjustmentPreset[]) => void;
}

const AdjustmentsContext = createContext<AdjustmentsContextValue | null>(null);

interface AdjustmentsContextProviderProps {
	baseUrl: string;
	children: ReactNode;
}

function AdjustmentsContextProvider({ baseUrl, children }: AdjustmentsContextProviderProps) {
	const { source } = useImageViewerContext();
	const { slideId } = source;
	const emit = useEmitEvent();
	// Presets are personal, so always your own collection, whichever you're working in.
	const { personalCollectionId: collectionId, status: collectionStatus } = useCollectionContext();
	const { authFetch } = useAuthContext();

	const [values, setValues] = useState<ImageAdjustmentValues>({ ...DEFAULT_ADJUSTMENTS });
	const [presets, setPresets] = useState<ImageAdjustmentPreset[]>([]);
	const [status, setStatus] = useState<Status>("loading");

	const resetValues = () => setValues({ ...DEFAULT_ADJUSTMENTS });

	// Same reasoning as AnnotationStoreContext's load effect - presets need to
	// survive a reload, so they live server-side rather than in plain state.
	useEffect(() => {
		let cancelled = false;

		if (collectionId === null) {
			setStatus(collectionStatus === "error" ? "error" : "loading");
			setPresets([]);
			return;
		}

		setStatus("loading");

		authFetch(`${baseUrl}/imageadjustments?collectionId=${encodeURIComponent(collectionId)}`)
			.then((response) => {
				if (!response.ok) throw new Error(String(response.status));
				return response.json() as Promise<ImageAdjustmentPreset[]>;
			})
			.then((data) => {
				if (cancelled) return;
				setPresets(data);
				setStatus("ready");
			})
			.catch(() => {
				if (!cancelled) {
					setStatus("error");
					emit("imageadjustments:load-error", { slideId });
				}
			});

		return () => {
			cancelled = true;
		};
	}, [baseUrl, slideId, collectionId, collectionStatus, emit, authFetch]);

	// Writes are optimistic, same as AnnotationStoreContext - shown straight
	// away, and put back with a toast if annotation-store turns them down. Presets
	// aren't sent to anyone, so it's only here.
	const savePreset = (name: string) => {
		// Same reasoning as AnnotationStoreContext.addAnnotation - the panel
		// doesn't wait on this context's own status before letting Save happen.
		if (collectionId === null) {
			emit("imageadjustment:created:error", { name });
			return;
		}
		const preset: ImageAdjustmentPreset = {
			imageAdjustmentId: newId(),
			collectionId,
			adjustmentName: name,
			adjustments: serializeAdjustments(values),
			created: new Date().toISOString(),
		};
		setPresets((current) => [...current, preset]);
		emit("imageadjustment:created", preset);
		authFetch(`${baseUrl}/imageadjustments`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(preset),
		})
			.then((response) => {
				if (!response.ok) throw new Error(String(response.status));
			})
			.catch(() => {
				setPresets((current) => current.filter((p) => p.imageAdjustmentId !== preset.imageAdjustmentId));
				emit("imageadjustment:created:error", preset);
			});
	};

	// Purely local - loads a saved preset's values onto the live sliders. No
	// network call: applying is just choosing what to preview, not a write.
	const applyPreset = (id: string) => {
		const preset = presets.find((p) => p.imageAdjustmentId === id);
		if (!preset) return;
		setValues(parseAdjustments(preset.adjustments));
	};

	// "Overwrite this preset with what's on the sliders now."
	const updatePreset = (id: string) => {
		const preset = presets.find((p) => p.imageAdjustmentId === id);
		if (!preset) return;
		const updated = withUpdatedAdjustments(preset, values);
		setPresets((current) => current.map((p) => (p.imageAdjustmentId === id ? updated : p)));
		emit("imageadjustment:updated", updated);
		authFetch(`${baseUrl}/imageadjustments/${id}`, {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(updated),
		})
			.then((response) => {
				if (!response.ok) throw new Error(String(response.status));
			})
			.catch(() => {
				setPresets((current) => current.map((p) => (p.imageAdjustmentId === id ? preset : p)));
				emit("imageadjustment:updated:error", updated);
			});
	};

	const deletePreset = (id: string) => {
		const preset = presets.find((p) => p.imageAdjustmentId === id);
		setPresets((current) => current.filter((p) => p.imageAdjustmentId !== id));
		emit("imageadjustment:deleted", { id });
		authFetch(`${baseUrl}/imageadjustments/${id}`, { method: "DELETE" })
			.then((response) => {
				if (!response.ok) throw new Error(String(response.status));
			})
			.catch((error: unknown) => {
				if (!deleteStillThere(failedStatus(error))) return;
				if (preset) setPresets((current) => (current.some((p) => p.imageAdjustmentId === id) ? current : [...current, preset]));
				emit("imageadjustment:deleted:error", { id });
			});
	};

	const addRestored = (restored: ImageAdjustmentPreset[]) => {
		if (restored.length === 0) return;
		setPresets((current) => [...current, ...restored.filter((p) => !current.some((known) => known.imageAdjustmentId === p.imageAdjustmentId))]);
	};

	return (
		<AdjustmentsContext.Provider
			value={{
				values,
				setValues,
				resetValues,
				presets,
				status,
				savePreset,
				applyPreset,
				updatePreset,
				deletePreset,
				addRestored,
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
