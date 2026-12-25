import type { AdjustmentsContextValue } from "../../context/AdjustmentsContext";
import type { ImageAdjustmentPreset } from "../../interfaces/ImageAdjustment";
import type { MenuItem } from "../panel/menuItems";
import { alreadyShared, DEFAULT_ADJUSTMENTS, type ImageAdjustmentValues } from "./adjustments";

type Slider = keyof ImageAdjustmentValues;

interface SliderMenu {
	slider: Slider;
	// The one it's in, and every slider in it.
	group: "tone" | "colour";
	sliders: Slider[];
	values: ImageAdjustmentValues;
	onChange: (values: ImageAdjustmentValues) => void;
	copy: (text: string, what: string) => void;
}

function sliderItems({ slider, group, sliders, values, onChange, copy }: SliderMenu): MenuItem[] {
	const resetItem = (label: string, keys: Slider[]): MenuItem => ({
		label,
		disabled: keys.every((key) => values[key] === DEFAULT_ADJUSTMENTS[key]),
		onSelect: () => onChange({ ...values, ...Object.fromEntries(keys.map((key) => [key, DEFAULT_ADJUSTMENTS[key]])) }),
	});
	return [
		resetItem(`Reset to ${DEFAULT_ADJUSTMENTS[slider].toFixed(2)}`, [slider]),
		resetItem(`Reset ${group} sliders`, sliders),
		{ label: "Copy value", onSelect: () => copy(values[slider].toFixed(2), `the ${slider} value`) },
	];
}

type PresetMenu = Pick<
	AdjustmentsContextValue,
	| "presets"
	| "status"
	| "sessionPresets"
	| "imagePresets"
	| "savePresetToYours"
	| "savePresetToImage"
	| "sharePreset"
	| "renamePreset"
	| "updatePreset"
	| "deletePreset"
> & {
	userId: string;
	guest: boolean;
	inSession: boolean;
	canEdit: boolean;
};

const copyItem = (label: string, done: string, preset: ImageAdjustmentPreset, there: ImageAdjustmentPreset[], onCopy: (preset: ImageAdjustmentPreset) => void): MenuItem =>
	alreadyShared(preset, there) ? { label: done, disabled: true } : { label, onSelect: () => onCopy(preset) };

function toYours(preset: ImageAdjustmentPreset, { presets, status, savePresetToYours }: PresetMenu): MenuItem {
	const label = "Save to your presets";
	// Until they've loaded there's no telling if you have it already.
	return status === "ready" ? copyItem(label, "In your presets", preset, presets, savePresetToYours) : { label, disabled: true };
}

const toImage = (preset: ImageAdjustmentPreset, { imagePresets, savePresetToImage }: PresetMenu) =>
	copyItem("Save to this image", "Saved to this image", preset, imagePresets, savePresetToImage);

const changes = (preset: ImageAdjustmentPreset, { renamePreset, updatePreset, deletePreset }: PresetMenu): MenuItem[] => [
	{ label: "Rename…", ask: { label: "New preset name", submit: "Rename", onSave: (name) => renamePreset(preset, name) } },
	{ label: "Update from sliders", onSelect: () => updatePreset(preset) },
	{ label: "Delete preset", danger: true, onSelect: () => deletePreset(preset) },
];

// One under This session.
function sessionPresetItems(preset: ImageAdjustmentPreset, menu: PresetMenu): MenuItem[] {
	return [...(menu.guest ? [] : [toYours(preset, menu), toImage(preset, menu)]), ...(menu.canEdit ? changes(preset, menu) : [])];
}

// One under This image. Only whoever saved it can change it.
function imagePresetItems(preset: ImageAdjustmentPreset, menu: PresetMenu): MenuItem[] {
	if (menu.guest) return [];
	return [toYours(preset, menu), ...(preset.userId === menu.userId ? changes(preset, menu) : [])];
}

// One under Yours.
function ownPresetItems(preset: ImageAdjustmentPreset, menu: PresetMenu): MenuItem[] {
	const share = copyItem("Share with this session", "Shared with this session", preset, menu.sessionPresets, menu.sharePreset);
	return [...(menu.inSession && menu.canEdit ? [share] : []), toImage(preset, menu), ...changes(preset, menu)];
}

export { imagePresetItems, ownPresetItems, sessionPresetItems, sliderItems };
export type { PresetMenu };
