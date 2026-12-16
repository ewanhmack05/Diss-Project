import type { ChoiceSpec } from "../../choicePreference";

// Cards or filmstrip - your own setting, from the user panel.
type GalleryView = "cards" | "filmstrip";

const GALLERY_VIEW: ChoiceSpec<GalleryView> = { key: "galleryView", choices: ["cards", "filmstrip"], fallback: "cards" };

export { GALLERY_VIEW };
export type { GalleryView };
