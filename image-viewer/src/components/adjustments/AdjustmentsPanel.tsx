import { useState, type ChangeEvent, type FormEvent } from "react";
import { useAdjustmentsContext } from "../../context/AdjustmentsContext";
import { useAuthContext } from "../../context/AuthContext";
import { usePanelLayout } from "../panel/PanelContext";
import MoreMenu from "../panel/MoreMenu";
import Icon from "../../icons/Icon";
import resetSvg from "../../icons/reset.svg?raw";
import chevronDownSvg from "../../icons/chevron-down.svg?raw";
import chevronRightSvg from "../../icons/chevron-right.svg?raw";
import { isDefaultAdjustments, type ImageAdjustmentValues } from "./adjustments";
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
	const { values, setValues, resetValues, presets, status, savePreset, applyPreset, updatePreset, deletePreset } = useAdjustmentsContext();
	const { user } = useAuthContext();
	const layout = usePanelLayout();
	const compact = layout === "tall-compact";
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

	const presetCount = status === "ready" && !user.guest ? <span className="pn-count">{presets.length}</span> : null;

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
						<button type="button" className="adjustments-fold" aria-expanded={showPresets} onClick={() => setPresetsOpen(!showPresets)}>
							<Icon svg={showPresets ? chevronDownSvg : chevronRightSvg} size={10} />
							Presets
						</button>
						{presetCount}
					</h3>
					{showPresets && (
						<div className="adjustments-presets-body">
							{user.guest ? (
								// Presets are saved to your own collection, which a guest doesn't have.
								<p className="pn-empty">Sign in to save presets</p>
							) : status === "loading" ? (
								<p className="pn-empty">Loading...</p>
							) : status === "error" ? (
								<p className="pn-empty">Couldn't load presets</p>
							) : presets.length === 0 ? (
								<p className="pn-empty">No presets yet</p>
							) : (
								<ul className="adjustments-list">
									{presets.map((preset) => (
										<li key={preset.imageAdjustmentId} className="pn-row">
											<span className="adjustments-preset-name">{preset.adjustmentName}</span>
											<button type="button" className="pn-btn adjustments-apply" onClick={() => applyPreset(preset.imageAdjustmentId)}>
												Apply
											</button>
											<MoreMenu
												label={`More options for ${preset.adjustmentName}`}
												items={[
													{ label: "Update from sliders", onSelect: () => updatePreset(preset.imageAdjustmentId) },
													{ label: "Delete preset", danger: true, onSelect: () => deletePreset(preset.imageAdjustmentId) },
												]}
											/>
										</li>
									))}
								</ul>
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
