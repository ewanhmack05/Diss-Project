import type { ImageAdjustmentValues } from "../components/adjustments/adjustments";

interface ImageAdjustmentPreset {
	imageAdjustmentId: string;
	// The session it's shared with. Your own aren't in one.
	collectionId?: string;
	// The image it's saved to, for anyone who opens it. Null on your own - and a
	// session's have one too, so look at collectionId first.
	slideId?: string | null;
	// Only there on yours.
	userId?: string;
	adjustmentName: string;
	adjustments: string;
	created: string;
}

export type { ImageAdjustmentPreset, ImageAdjustmentValues };
