import { useRulerContext } from "../../context/RulerContext";
import { useDrawContext } from "../../context/DrawContext";
import { useCellCountDrawContext } from "../../context/CellCountDrawContext";
import { PanelActions, usePanelLayout } from "../panel/PanelContext";
import MoreMenu, { type MenuItem } from "../panel/MoreMenu";
import { RightClickRow } from "../panel/RightClickMenu";
import { useAnnotationGroupContext } from "../../context/AnnotationGroupContext";
import { useAnnotationStoreContext } from "../../context/AnnotationStoreContext";
import { useCollectionContext } from "../../context/CollectionContext";
import { useNavigationContext } from "../../context/NavigationContext";
import { useSliceContext } from "../../context/SliceContext";
import { useSlideMapContext } from "../../context/SlideMapContext";
import { useToolbarContext } from "../../context/ToolbarContext";
import { useCopyText } from "../panel/useCopyText";
import { newId } from "../../newId";
import { MEASUREMENTS, measurementAnnotation } from "./rulerAnnotation";
import { measurementMenuItems, zoomToMeasurement } from "./rulerMenus";
import Icon from "../../icons/Icon";
import eyeSvg from "../../icons/eye.svg?raw";
import eyeOffSvg from "../../icons/eye-off.svg?raw";
import pauseSvg from "../../icons/pause.svg?raw";
import { measurementLabel, type Measurement } from "./ruler";
import "./RulerPanel.css";

// Shared right only fits the latest few.
const COMPACT_RECENT = 3;

function timeOf(measurement: Measurement): string {
	return new Date(measurement.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function sliceOf(measurement: Measurement): string | null {
	return measurement.slice === null ? null : `Slice ${measurement.slice + 1}`;
}

function RulerPanel() {
	const { history, shown, showMeasurement, removeMeasurement, clearHistory } = useRulerContext();
	const { activeTool, pending, colour, lineStyle, lineThickness } = useDrawContext();
	const { raiseTool, setPanelTab } = useToolbarContext();
	const { addAnnotation } = useAnnotationStoreContext();
	const { groupNamed } = useAnnotationGroupContext();
	const { active, canEdit, collectionId } = useCollectionContext();
	const { counting } = useCellCountDrawContext();
	const { presenting } = useNavigationContext();
	const { view, setView, showSlice } = useSliceContext();
	const { slideMap } = useSlideMapContext();
	const copyText = useCopyText();
	const layout = usePanelLayout();
	const wide = layout.startsWith("wide");
	// The map only measures while no drawing tool or count wants the clicks.
	const paused = !!activeTool || counting;

	const listed = layout === "tall-compact" ? history.slice(0, COMPACT_RECENT) : history;
	const older = history.length - listed.length;

	// In the colour and line new annotations get. The annotation draws the same
	// line, so the measurement goes - and they only show with Annotations open.
	const convert = (measurement: Measurement) => {
		void groupNamed(MEASUREMENTS).then((id) => addAnnotation(measurementAnnotation(measurement, { colour, lineStyle, lineThickness }, newId(), id)));
		removeMeasurement(measurement.id);
		// A shape waiting for its name keeps the Draw tab until it has one.
		if (!pending) setPanelTab("annotations", "saved");
		raiseTool("annotations");
	};
	const menuFor = (measurement: Measurement): MenuItem[] =>
		measurementMenuItems({
			presenting,
			viewOnly: active?.myRole === "viewer",
			canSave: canEdit && collectionId !== null,
			onZoom: () => slideMap && zoomToMeasurement(measurement, slideMap.map, { view, setView, showSlice, showMeasurement }),
			onCopy: () => copyText(measurementLabel(measurement), "the distance"),
			onConvert: () => convert(measurement),
			onRemove: () => removeMeasurement(measurement.id),
		});

	const foot = (
		<div className="pn-foot">
			<button type="button" className="pn-btn" disabled={!shown} onClick={() => showMeasurement(null)}>
				Hide line
			</button>
		</div>
	);

	return (
		<>
			<PanelActions>
				<MoreMenu label="More ruler options" items={[{ label: "Clear all", danger: true, disabled: history.length === 0, onSelect: clearHistory }]} />
			</PanelActions>
			<div className="pn-cols ruler-panel">
				<div className="pn-col">
					<section className="pn-sec ruler-distance">
						<h3 className="pn-sec-h">Distance</h3>
						{paused && (
							<p className="pn-note ruler-paused">
								<Icon svg={pauseSvg} size={16} />
								Paused while a drawing tool or count is on
							</p>
						)}
						{shown ? (
							<RightClickRow label={`Options for ${measurementLabel(shown)}`} items={menuFor(shown)} className="ruler-shown">
								<output className="ruler-readout pn-num">{measurementLabel(shown)}</output>
								<p className="pn-meta ruler-when">{[timeOf(shown), sliceOf(shown)].filter(Boolean).join(" · ")}</p>
								{shown.realDistanceMicrons === null && <p className="pn-note">No pixel size on this slide, so it's in px</p>}
							</RightClickRow>
						) : (
							!paused && <p className="ruler-hint">Click two points to measure</p>
						)}
					</section>
					{wide && foot}
				</div>
				<section className="pn-col ruler-recent" aria-label="Recent measurements">
					<h3 className="pn-sec-h ruler-recent-h">
						Recent <span className="pn-count">{history.length}</span>
					</h3>
					{history.length === 0 ? (
						<p className="pn-empty">No measurements yet</p>
					) : (
						<ul className="ruler-list">
							{listed.map((measurement) => {
								const isShown = shown?.id === measurement.id;
								const label = measurementLabel(measurement);
								return (
									<li key={measurement.id}>
										<RightClickRow label={`Options for ${label}`} items={menuFor(measurement)} className={`pn-row${isShown ? " sel" : ""}`}>
											<button
												type="button"
												className="pn-row-main"
												onClick={() => showMeasurement(measurement.id)}
												aria-label={`Show ${label} on the map`}
											>
												<span className="ruler-row-value pn-num">{label}</span>
												<span className="pn-meta ruler-row-slice">{sliceOf(measurement)}</span>
												<span className="pn-meta">{timeOf(measurement)}</span>
											</button>
											<button
												type="button"
												className={`pn-ib${isShown ? " on" : ""}`}
												aria-label={isShown ? `Hide ${label}` : `Show ${label}`}
												aria-pressed={isShown}
												onClick={() => showMeasurement(isShown ? null : measurement.id)}
											>
												<Icon svg={isShown ? eyeSvg : eyeOffSvg} size={16} />
											</button>
											<MoreMenu label={`More options for ${label}`} items={menuFor(measurement)} />
										</RightClickRow>
									</li>
								);
							})}
						</ul>
					)}
					{older > 0 && <p className="pn-meta ruler-older">+{older} older</p>}
				</section>
			</div>
			{!wide && foot}
		</>
	);
}

export default RulerPanel;
