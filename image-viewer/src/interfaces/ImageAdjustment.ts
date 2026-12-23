import type { ImageAdjustmentValues } from "../components/adjustments/adjustments";

interface ImageAdjustmentPreset {
	imageAdjustmentId: string;
	// The session it's shared with. Your own aren't in one.
	collectionId?: string;
	adjustmentName: string;
	adjustments: string;
	created: string;
}

export type { ImageAdjustmentPreset, ImageAdjustmentValues };
