import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { useAdjustmentsContext } from "../../context/AdjustmentsContext";
import { useAuthContext } from "../../context/AuthContext";
import { useCollectionContext } from "../../context/CollectionContext";
import type { ImageAdjustmentPreset } from "../../interfaces/ImageAdjustment";
import { usePanelLayout } from "../panel/PanelContext";
import MoreMenu, { type MenuItem } from "../panel/MoreMenu";
import Icon from "../../icons/Icon";
import resetSvg from "../../icons/reset.svg?raw";
import chevronDownSvg from "../../icons/chevron-down.svg?raw";
import chevronRightSvg from "../../icons/chevron-right.svg?raw";
import { alreadyShared, isDefaultAdjustments, type ImageAdjustmentValues } from "./adjustments";
import "./AdjustmentsPanel.css";

interface SliderField {
	key: keyof ImageAdjustmentValues;
	label: string;
	min: number;
	max: number;
	// The channel's own colour, as a dot by its name.
	dot?: string;
}

const TONE: SliderField[] = [
	{ key: "brightness", label: "Brightness", min: -1, max: 1 },
	{ key: "contrast", label: "Contrast", min: -1, max: 1 },
	{ key: "gamma", label: "Gamma", min: 0.1, max: 3 },
];

const COLOUR: SliderField[] = [
	{ key: "red", label: "Red", min: 0, max: 2, dot: "#e05252" },
	{ key: "green", label: "Green", min: 0, max: 2, dot: "#4caf6a" },
	{ key: "blue", label: "Blue", min: 0, max: 2, dot: "#4f8fd9" },
];

function AdjustmentsPanel() {
	const { values, setValues, resetValues, presets, sessionPresets, imagePresets, status, savePreset, applyPreset, updatePreset, deletePreset, sharePreset, savePresetToImage, reload } =
		useAdjustmentsContext();
	const { user } = useAuthContext();
	const { session, canEdit } = useCollectionContext();
	const layout = usePanelLayout();
	const compact = layout === "tall-compact";
	// Nobody outside a session is told when someone saves one to the image, so
	// look again each time this opens.
	useEffect(reload, [reload]);
	const [presetName, setPresetName] = useState("");
	// Sharing the right edge, presets start folded so the sliders fit.
	const [presetsOpen, setPresetsOpen] = useState<boolean | null>(null);
	const showPresets = presetsOpen ?? !compact;

	const handleSliderChange = (key: keyof ImageAdjustmentValues) => (event: ChangeEvent<HTMLInputElement>) => {
		const value = Number(event.target.value);
		if (Number.isFinite(value)) {
			setValues({ ...values, [key]: value });
		}
	};

	const handleSave = (event: FormEvent) => {
		event.preventDefault();
		const trimmed = presetName.trim();
		if (!trimmed) return;
		savePreset(trimmed);
		setPresetName("");
	};

	const slider = ({ key, label, min, max, dot }: SliderField) => (
		<div key={key} className="pn-sl">
			<label htmlFor={`adjustments-${key}`} className="adjustments-label">
				{dot && <span className="adjustments-dot" style={{ background: dot }} />}
				{label}
			</label>
			<input id={`adjustments-${key}`} type="range" min={min} max={max} step={0.01} value={values[key]} onChange={handleSliderChange(key)} />
			<output htmlFor={`adjustments-${key}`} className="pn-num adjustments-value">
				{values[key].toFixed(2)}
			</output>
		</div>
	);

	const presetCount = status === "ready" && !user.guest ? <span className="pn-count">{presets.length + sessionPresets.length + imagePresets.length}</span> : null;

	const changes = (preset: ImageAdjustmentPreset): MenuItem[] => [
		{ label: "Update from sliders", onSelect: () => updatePreset(preset) },
		{ label: "Delete preset", danger: true, onSelect: () => deletePreset(preset) },
	];
	const share = (preset: ImageAdjustmentPreset): MenuItem[] => {
		if (!session || !canEdit) return [];
		return [
			alreadyShared(preset, sessionPresets)
				? { label: "Shared with this session", disabled: true }
				: { label: "Share with this session", onSelect: () => sharePreset(preset) },
		];
	};
	const toImage = (preset: ImageAdjustmentPreset): MenuItem =>
		alreadyShared(preset, imagePresets)
			? { label: "Saved to this image", disabled: true }
			: { label: "Save to this image", onSelect: () => savePresetToImage(preset) };
	const list = (shown: ImageAdjustmentPreset[], items: (preset: ImageAdjustmentPreset) => MenuItem[]) => (
		<ul className="adjustments-list">
			{shown.map((preset) => {
				const menu = items(preset);
				return (
					<li key={preset.imageAdjustmentId} className="pn-row">
						<span className="adjustments-preset-name" title={preset.adjustmentName}>
							{preset.adjustmentName}
						</span>
						<button type="button" className="pn-btn adjustments-apply" aria-label={`Apply ${preset.adjustmentName}`} onClick={() => applyPreset(preset)}>
							Apply
						</button>
						{menu.length > 0 && <MoreMenu label={`More options for ${preset.adjustmentName}`} items={menu} />}
					</li>
				);
			})}
		</ul>
	);

	const foot = !user.guest && showPresets && (
		<form className="pn-foot" onSubmit={handleSave}>
			<input
				type="text"
				className="pn-field adjustments-name"
				value={presetName}
				maxLength={64}
				placeholder="Preset name"
				aria-label="Preset name"
				onChange={(event) => setPresetName(event.target.value)}
			/>
			<button type="submit" className="pn-btn pn-btn-primary" disabled={!presetName.trim()}>
				Save
			</button>
		</form>
	);

	return (
		<>
			<div className="pn-cols adjustments-panel">
				<section className="pn-col pn-sec adjustments-image">
					<h3 className="pn-sec-h">
						Image
						<button type="button" className="pn-ib adjustments-reset" aria-label="Reset all sliders" title="Reset" disabled={isDefaultAdjustments(values)} onClick={resetValues}>
							<Icon svg={resetSvg} size={16} />
						</button>
					</h3>
					<div className="adjustments-groups">
						<div className="adjustments-group">
							<p className="adjustments-group-h">Tone</p>
							{TONE.map(slider)}
						</div>
						<div className="adjustments-group">
							<p className="adjustments-group-h">Colour</p>
							{COLOUR.map(slider)}
						</div>
					</div>
				</section>
				<section className="pn-col adjustments-presets">
					<h3 className="pn-sec-h adjustments-presets-h">
						<button type="button" className="pn-fold" aria-expanded={showPresets} onClick={() => setPresetsOpen(!showPresets)}>
							<Icon svg={showPresets ? chevronDownSvg : chevronRightSvg} size={10} />
							Presets
						</button>
						{presetCount}
					</h3>
					{showPresets && (
						<div className="adjustments-presets-body">
							{sessionPresets.length > 0 && (
								<>
									<p className="adjustments-group-h adjustments-list-h">This session</p>
									{list(sessionPresets, (preset) => [...(user.guest ? [] : [toImage(preset)]), ...(canEdit ? changes(preset) : [])])}
								</>
							)}
							{imagePresets.length > 0 && (
								<>
									<p className="adjustments-group-h adjustments-list-h">This image</p>
									{list(imagePresets, (preset) => (preset.userId === user.id && !user.guest ? changes(preset) : []))}
								</>
							)}
							{sessionPresets.length + imagePresets.length > 0 && <p className="adjustments-group-h adjustments-list-h">Yours</p>}
							{user.guest ? (
								// A guest has no account to keep them on.
								<p className="pn-empty">Sign in to save presets</p>
							) : status === "loading" ? (
								<p className="pn-empty">Loading...</p>
							) : status === "error" ? (
								<p className="pn-empty">Couldn't load presets</p>
							) : presets.length === 0 ? (
								<p className="pn-empty">No presets yet</p>
							) : (
								list(presets, (preset) => [...share(preset), toImage(preset), ...changes(preset)])
							)}
						</div>
					)}
					{layout.startsWith("wide") && foot}
				</section>
			</div>
			{!layout.startsWith("wide") && foot}
		</>
	);
}

export default AdjustmentsPanel;
