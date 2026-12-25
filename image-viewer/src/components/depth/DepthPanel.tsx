import { useState, type ChangeEvent } from "react";
import { useSliceContext } from "../../context/SliceContext";
import { useRealtimeContext } from "../../context/RealtimeContext";
import { PanelActions, usePanelLayout } from "../panel/PanelContext";
import MoreMenu, { type MenuItem } from "../panel/MoreMenu";
import { RightClickRow, useRightClickMenu } from "../panel/RightClickMenu";
import { useCopyText } from "../panel/useCopyText";
import Icon from "../../icons/Icon";
import resetSvg from "../../icons/reset.svg?raw";
import chevronLeftSvg from "../../icons/chevron-left.svg?raw";
import chevronRightSvg from "../../icons/chevron-right.svg?raw";
import chevronDownSvg from "../../icons/chevron-down.svg?raw";
import { gapsAround, sliceLabel } from "./slices";
import { spacingText, type CutAxis } from "./volume";
import MarkerSection from "./MarkerSection";
import SliceRangeBar from "./SliceRangeBar";
import { blockViewItems, gapItems, opacityItems, rangeItems, resetBlockItem, sliceItems, stretchItems, whereItems } from "./depthMenus";
import { useBlock } from "./useBlock";
import "./DepthPanel.css";

const MARKS_WITH_GAPS = 60;

const CUTS: { axis: CutAxis; label: string }[] = [
	{ axis: "none", label: "None" },
	{ axis: "x", label: "X" },
	{ axis: "y", label: "Y" },
	{ axis: "diagonal", label: "Diagonal" },
];

function numberFrom(event: ChangeEvent<HTMLInputElement>): number | null {
	const value = Number(event.target.value);
	return Number.isFinite(value) ? value : null;
}

// Moving through a volume's slices, flat or as a block. Only offered when
// the slide has more than one slice (see Toolbar).
function DepthPanel() {
	const { slices, current, defaultSlice, showSlice, step, view, setView } = useSliceContext();
	// Past this, a mark per slice with space between doesn't fit, so they close up.
	const dense = slices.length > MARKS_WITH_GAPS;
	const block = useBlock();
	const { settings, count, locked, onChange: changeSettings, onCut: cutYourself, onResetView: resetView } = block;
	// The host, with others in the session, can point everyone at a spot in 3D.
	const { me, others } = useRealtimeContext();
	const pointing = !!me?.host && others.length > 0;
	const gaps = gapsAround(slices, current);
	const layout = usePanelLayout();
	const compact = layout === "tall-compact";
	// Sharing the right edge, the block's settings start folded.
	const [blockOpen, setBlockOpen] = useState<boolean | null>(null);
	const showBlock = blockOpen ?? !compact;
	const threeD = view === "3d";

	// Nothing's yours to change while someone presents.
	const unlessLocked = (items: MenuItem[]) => (locked ? undefined : items);
	const sliceMenu = useRightClickMenu(`Options for slice ${current + 1} of ${count}`, unlessLocked(sliceItems({ current, count, onShow: showSlice, copy: useCopyText() })));
	const blockMenu = useRightClickMenu("Options for the block", unlessLocked([resetBlockItem(block)]));

	const hint = locked
		? null
		: threeD
			? `Drag to turn, click to open in 2D${pointing ? ", Shift-click to point" : ""}`
			: "Page Up / Page Down to step";

	return (
		<>
			<PanelActions>
				<MoreMenu
					label="More depth options"
					items={[
						{ label: `Back to slice ${defaultSlice + 1}`, disabled: locked || current === defaultSlice, onSelect: () => showSlice(defaultSlice) },
						...(threeD ? blockViewItems(block) : []),
					]}
				/>
			</PanelActions>
			{locked && <p className="pn-note warn depth-lock">{threeD ? "Presenter is turning the block" : "Presenter is choosing the slice"}</p>}
			<div className="pn-cols depth-panel">
				<section className="pn-col pn-sec depth-slice">
					<div className="pn-seg depth-views" role="group" aria-label="View">
						<button type="button" aria-pressed={!threeD} disabled={locked} onClick={() => setView("2d")}>
							2D
						</button>
						<button type="button" aria-pressed={threeD} disabled={locked} onClick={() => setView("3d")}>
							3D
						</button>
					</div>
					<div className="depth-slice-row">
						<span className="depth-slice-label pn-num" onContextMenu={sliceMenu.onContextMenu}>
							{sliceLabel(current, count)}
						</span>
						<button type="button" className="pn-ib" aria-label="Previous slice" title="Previous slice (Page Up)" disabled={locked || current === 0} onClick={() => step(-1)}>
							<Icon svg={chevronLeftSvg} size={12} />
						</button>
						<button type="button" className="pn-ib" aria-label="Next slice" title="Next slice (Page Down)" disabled={locked || current === count - 1} onClick={() => step(1)}>
							<Icon svg={chevronRightSvg} size={12} />
						</button>
						<button
							type="button"
							className="pn-ib"
							aria-label={`Back to slice ${defaultSlice + 1}`}
							title={`Back to slice ${defaultSlice + 1}`}
							disabled={locked || current === defaultSlice}
							onClick={() => showSlice(defaultSlice)}
						>
							<Icon svg={resetSvg} size={16} />
						</button>
					</div>
					<input
						className="depth-slider"
						type="range"
						min={0}
						max={count - 1}
						step={1}
						value={current}
						onChange={(event) => {
							const value = numberFrom(event);
							if (value !== null) showSlice(value);
						}}
						onContextMenu={sliceMenu.onContextMenu}
						disabled={locked}
						aria-label="Slice"
						aria-valuetext={sliceLabel(current, count)}
					/>
					{/* One mark per slice, under the slider. A gap is a break in the row. */}
					<div className={`depth-marks${dense ? " dense" : ""}`} aria-hidden="true" onContextMenu={sliceMenu.onContextMenu}>
						{slices.map((slice) => (
							<span
								key={slice.index}
								className={["depth-mark", slice.gapBefore ? "gap" : "", slice.index === current ? "current" : "", slice.index === defaultSlice ? "default" : ""]
									.filter(Boolean)
									.join(" ")}
							/>
						))}
					</div>
					{(gaps.before || gaps.after) && (
						<p className="pn-note depth-gap">
							{gaps.before && gaps.after ? "Missing cuts either side of this slice" : gaps.before ? "Missing cuts before this slice" : "Missing cuts after this slice"}
						</p>
					)}
					{hint && <p className="pn-meta depth-hint">{hint}</p>}
					{sliceMenu.popup}
				</section>

				{threeD && (
					<section className="pn-col pn-sec depth-block">
						<h3 className="pn-sec-h" onContextMenu={blockMenu.onContextMenu}>
							<button type="button" className="pn-fold" aria-expanded={showBlock} onClick={() => setBlockOpen(!showBlock)}>
								<Icon svg={showBlock ? chevronDownSvg : chevronRightSvg} size={10} />
								Block
							</button>
							<button type="button" className="pn-ib depth-sec-reset" aria-label="Reset view" title="Reset view" disabled={locked} onClick={resetView}>
								<Icon svg={resetSvg} size={16} />
							</button>
						</h3>
						{blockMenu.popup}
						{showBlock && (
							// The presenter's block while they present - see NavigationContext. Turning it is still yours.
							<fieldset className="depth-settings" disabled={locked}>
								<RightClickRow label="Options for slices drawn" items={unlessLocked(rangeItems(block, current))} className="pn-sl stack">
									<span>Slices drawn</span>
									<span className="pn-num depth-value">
										{settings.firstSlice + 1}-{settings.lastSlice + 1}
									</span>
									<SliceRangeBar range={settings} count={count} onChange={(range) => changeSettings({ firstSlice: range.firstSlice, lastSlice: range.lastSlice })} />
								</RightClickRow>

								<div className="pn-sl stack">
									<span>Cut</span>
									<span />
									<div className="pn-seg" role="group" aria-label="Cut">
										{CUTS.map(({ axis, label }) => (
											<button key={axis} type="button" aria-pressed={settings.cut === axis} onClick={() => cutYourself({ cut: axis })}>
												{label}
											</button>
										))}
									</div>
								</div>

								{settings.cut !== "none" && (
									<RightClickRow label="Options for where the cut is" items={unlessLocked(whereItems(block))} className="pn-sl stack">
										<label htmlFor="depth-cut-position">Where</label>
										<span className="pn-num depth-value">{Math.round(settings.cutPosition * 100)}%</span>
										<input
											id="depth-cut-position"
											type="range"
											min={0}
											max={1}
											step={0.01}
											value={settings.cutPosition}
											onChange={(event) => {
												const value = numberFrom(event);
												if (value !== null) cutYourself({ cutPosition: value });
											}}
										/>
									</RightClickRow>
								)}

								<RightClickRow label="Options for opacity" items={unlessLocked(opacityItems(block))} className="pn-sl stack">
									<label htmlFor="depth-opacity">Opacity</label>
									<span className="pn-num depth-value">{Math.round(settings.opacity * 100)}%</span>
									<input
										id="depth-opacity"
										type="range"
										min={0.05}
										max={1}
										step={0.05}
										value={settings.opacity}
										onChange={(event) => {
											const value = numberFrom(event);
											if (value !== null) changeSettings({ opacity: value });
										}}
									/>
								</RightClickRow>

								<RightClickRow label="Options for depth" items={unlessLocked(stretchItems(block))} className="pn-sl stack">
									<label htmlFor="depth-stretch">Depth</label>
									<span className="pn-num depth-value">{settings.trueDepth ? "True" : `x${settings.stretch.toFixed(2).replace(/\.?0+$/, "")}`}</span>
									<input
										id="depth-stretch"
										type="range"
										min={0.25}
										max={4}
										step={0.25}
										value={settings.stretch}
										onChange={(event) => {
											const value = numberFrom(event);
											if (value !== null) changeSettings({ stretch: value, trueDepth: false });
										}}
									/>
								</RightClickRow>

								<RightClickRow label="Options for the gap between slices" items={unlessLocked(gapItems(block))} className="pn-sl stack">
									<label htmlFor="depth-spacing">Gap between slices</label>
									<span className="pn-num depth-value">{spacingText(settings.spacing)}</span>
									<input
										id="depth-spacing"
										type="range"
										min={0}
										max={8}
										step={0.5}
										value={settings.spacing}
										onChange={(event) => {
											const value = numberFrom(event);
											if (value !== null) changeSettings({ spacing: value });
										}}
									/>
								</RightClickRow>

								<div className="depth-chips">
									<button type="button" className="pn-chip" aria-pressed={settings.trueDepth} title="As thick as the sections are" onClick={() => changeSettings({ trueDepth: !settings.trueDepth })}>
										True depth
									</button>
									<button type="button" className="pn-chip" aria-pressed={settings.guides} onClick={() => changeSettings({ guides: !settings.guides })}>
										Outline and grid
									</button>
								</div>
							</fieldset>
						)}
					</section>
				)}

				{threeD && <MarkerSection count={count} locked={locked} />}
			</div>
		</>
	);
}

export default DepthPanel;
