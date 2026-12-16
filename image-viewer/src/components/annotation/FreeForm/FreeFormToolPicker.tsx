import { useId, useState, type ReactNode } from "react";
import { useDrawContext } from "../../../context/DrawContext";
import { useAnnotationGroupContext } from "../../../context/AnnotationGroupContext";
import { useCellCountDrawContext } from "../../../context/CellCountDrawContext";
import { ShapeOrder, ShapeTools, LineThicknessOptions, type LineStyleName } from "../Tools";
import { findGroup } from "../groupNamed";
import ColourPicker from "../../colour-picker/ColourPicker";
import { LinePreview, ShapeGlyph } from "../ShapeGlyph";
import { usePanelLayout } from "../../panel/PanelContext";
import Icon from "../../../icons/Icon";
import chevronDownSvg from "../../../icons/chevron-down.svg?raw";
import chevronRightSvg from "../../../icons/chevron-right.svg?raw";
import "./FreeForm.css";

type Fold = "line" | "colour" | "quick";

// A section that folds to its heading and a short summary when the panel
// shares the right edge - everywhere else it's always open.
function FoldSection({ title, summary, open, onFold, children }: { title: string; summary: ReactNode; open: boolean | null; onFold: () => void; children: ReactNode }) {
	return (
		<section className="pn-col pn-sec">
			<h3 className="pn-sec-h">
				{open === null ? (
					title
				) : (
					<button type="button" className="pn-fold" aria-expanded={open} onClick={onFold}>
						<Icon svg={open ? chevronDownSvg : chevronRightSvg} size={10} />
						{title}
					</button>
				)}
				{open === false && <span className="ff-summary">{summary}</span>}
			</h3>
			{open !== false && children}
		</section>
	);
}

function FreeFormToolPicker() {
	const { activeTool, setActiveTool, colour, setColour, lineThickness, setLineThickness, lineStyle, setLineStyle, quickDraw, setQuickDraw } =
		useDrawContext();
	const { groups } = useAnnotationGroupContext();
	const groupListId = useId();
	const newGroup = quickDraw.group.trim() !== "" && !findGroup(groups, quickDraw.group);
	// A map click can only mean one thing at a time - see MapNode's separate
	// Draw interaction and cell-count click listener, neither aware of the
	// other. Rather than let both fire, shape tools are unavailable while a
	// count is running; CellCounterToolPicker mirrors this the other way.
	const { counting } = useCellCountDrawContext();
	const compact = usePanelLayout() === "tall-compact";
	const [opened, setOpened] = useState<ReadonlySet<Fold>>(new Set());
	const openOf = (fold: Fold) => (compact ? opened.has(fold) : null);
	const toggle = (fold: Fold) =>
		setOpened((current) => {
			const next = new Set(current);
			if (!next.delete(fold)) next.add(fold);
			return next;
		});

	const hint = counting ? "Stop counting to draw." : quickDraw.enabled && !quickDraw.label.trim() ? "Quick draw needs a label." : activeTool ? null : "Pick a shape.";

	return (
		<div className="an-body">
			<div className="pn-cols ff-cols">
				<section className="pn-col pn-sec">
					<h3 className="pn-sec-h">Shape</h3>
					<div className="ff-tools" role="group" aria-label="Shape">
						{ShapeOrder.map((shape) => (
							<button
								key={shape}
								type="button"
								className={`pn-ib${activeTool === shape ? " on" : ""}`}
								aria-label={ShapeTools[shape].label}
								title={ShapeTools[shape].label}
								aria-pressed={activeTool === shape}
								disabled={counting}
								onClick={() => setActiveTool(activeTool === shape ? null : shape)}
							>
								<ShapeGlyph shape={shape} />
							</button>
						))}
					</div>
					{hint && <p className="pn-note ff-hint">{hint}</p>}
				</section>

				<FoldSection
					title="Line"
					summary={
						<>
							<LinePreview colour="currentColor" thickness={lineThickness} lineStyle={lineStyle} />
							{lineThickness}px {lineStyle}
						</>
					}
					open={openOf("line")}
					onFold={() => toggle("line")}
				>
					<div className="an-fields">
						<label className="an-field">
							Thickness
							<select className="pn-field" value={lineThickness} onChange={(e) => setLineThickness(Number(e.target.value))}>
								{LineThicknessOptions.map((thickness) => (
									<option key={thickness} value={thickness}>
										{thickness}px
									</option>
								))}
							</select>
						</label>
						<label className="an-field">
							Style
							<select className="pn-field" value={lineStyle} onChange={(e) => setLineStyle(e.target.value as LineStyleName)}>
								<option value="solid">Solid</option>
								<option value="dashed">Dashed</option>
							</select>
						</label>
					</div>
				</FoldSection>

				<FoldSection title="Colour" summary={<span className="ff-swatch" style={{ background: colour }} />} open={openOf("colour")} onFold={() => toggle("colour")}>
					<ColourPicker value={colour} onChange={setColour} />
				</FoldSection>

				<FoldSection title="Quick draw" summary={quickDraw.enabled ? "On" : "Off"} open={openOf("quick")} onFold={() => toggle("quick")}>
					<label className="an-check">
						<input type="checkbox" checked={quickDraw.enabled} onChange={(e) => setQuickDraw({ ...quickDraw, enabled: e.target.checked })} />
						Save every shape with these details
					</label>
					{quickDraw.enabled && (
						<div className="ff-quick">
							<label className="an-field">
								Label
								<input
									type="text"
									className="pn-field"
									value={quickDraw.label}
									maxLength={64}
									placeholder="Used for every shape"
									onChange={(e) => setQuickDraw({ ...quickDraw, label: e.target.value })}
								/>
							</label>
							<label className="an-field">
								Group
								<input
									type="text"
									className="pn-field"
									list={groupListId}
									value={quickDraw.group}
									maxLength={64}
									placeholder="Optional"
									onChange={(e) => setQuickDraw({ ...quickDraw, group: e.target.value })}
								/>
								<datalist id={groupListId}>
									{groups.map((group) => (
										<option key={group.id} value={group.name} />
									))}
								</datalist>
								{newGroup && <span className="pn-note">A new group, made with the next shape.</span>}
							</label>
							<label className="an-field">
								Notes
								<textarea
									className="pn-field"
									value={quickDraw.notes}
									maxLength={256}
									rows={2}
									placeholder="Optional"
									onChange={(e) => setQuickDraw({ ...quickDraw, notes: e.target.value })}
								/>
							</label>
						</div>
					)}
				</FoldSection>
			</div>
		</div>
	);
}

export default FreeFormToolPicker;
