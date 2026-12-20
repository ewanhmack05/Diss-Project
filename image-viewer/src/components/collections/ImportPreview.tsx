import { useMemo, useState } from "react";
import type { Collection } from "../../context/CollectionContext";
import { useEmitEvent } from "../../context/EventContext";
import { ShapeTools, type ShapeTool } from "../annotation/Tools";
import { parseCellCountDots } from "../cell-count/CellCountDots";
import { parseImport, type ParsedImport } from "./collectionGeoJson";
import { useCollectionFiles } from "./useCollectionFiles";

interface ImportPreviewProps {
	target: Collection;
	fileName: string;
	fileText: string;
	parsed: ParsedImport;
	onDone: () => void;
}

// Shown once a file's been read, before anything's saved - what's in it,
// what can't be used, and where it's going.
function ImportPreview({ target, fileName, fileText, parsed: firstRead, onDone }: ImportPreviewProps) {
	const { importInto } = useCollectionFiles();
	const emit = useEmitEvent();
	const [saving, setSaving] = useState(false);
	const [minScore, setMinScore] = useState(0);
	// The file's already been read once without a cut-off, so that's reused at 0.
	const parsed = useMemo(() => (minScore > 0 ? parseImport(fileText, undefined, minScore) : firstRead), [fileText, firstRead, minScore]);
	const { detections } = parsed;

	const shapes = new Map<ShapeTool, number>();
	for (const a of parsed.annotations) shapes.set(a.shape, (shapes.get(a.shape) ?? 0) + 1);
	const dots = parsed.cellCounts.reduce((sum, c) => sum + parseCellCountDots(c.dots).length, 0);
	const nothing = parsed.annotations.length === 0 && parsed.cellCounts.length === 0;

	const save = () => {
		setSaving(true);
		importInto(target.collectionId, parsed)
			.then(() => {
				emit("collection:imported", { collectionId: target.collectionId });
				onDone();
			})
			.catch(() => {
				emit("collection:import-error", { collectionId: target.collectionId });
				setSaving(false);
			});
	};

	return (
		<div className="co-panel">
			<div className="co-body">
				<section className="pn-sec">
					<h3 className="pn-sec-h">Import GeoJSON</h3>
					<p className="co-file" title={fileName}>
						{fileName}
					</p>
					<p className="pn-note">
						<span>
							Into <strong>{target.collectionName}</strong>
						</span>
					</p>
				</section>

				<section className="pn-sec">
					<h3 className="pn-sec-h">Found</h3>
					<ul className="co-found">
						<li>
							{parsed.annotations.length} {parsed.annotations.length === 1 ? "annotation" : "annotations"}
							{shapes.size > 0 && (
								<span className="pn-meta"> ({[...shapes].map(([shape, n]) => `${n} ${ShapeTools[shape].label.toLowerCase()}`).join(", ")})</span>
							)}
						</li>
						<li>
							{parsed.cellCounts.length} {parsed.cellCounts.length === 1 ? "cell count" : "cell counts"}
							{parsed.cellCounts.length > 0 && <span className="pn-meta"> ({dots} dots)</span>}
						</li>
						{parsed.groups.length > 0 && (
							<li>
								{parsed.groups.length} {parsed.groups.length === 1 ? "group" : "groups"}
								<span className="pn-meta"> ({parsed.groups.map((g) => g.name).join(", ")})</span>
							</li>
						)}
						{!!parsed.cellCountGroups?.length && (
							<li>
								{parsed.cellCountGroups.length} {parsed.cellCountGroups.length === 1 ? "cell count group" : "cell count groups"}
								<span className="pn-meta"> ({parsed.cellCountGroups.map((g) => g.name).join(", ")})</span>
							</li>
						)}
					</ul>
					<p className="pn-meta co-found-note">
						{nothing ? "Nothing in this file can be added." : "Added as new, saved by you. Read as slide pixels from the top left."}
					</p>
				</section>

				{detections?.scoreName && (
					<section className="pn-sec">
						<h3 className="pn-sec-h">Detections</h3>
						<div className="pn-sl">
							<label htmlFor="import-min-score">Lowest {detections.scoreName} kept</label>
							{/* shortcut: assumes scores run 0 to 1 like the probabilities CellViT and QuPath write; read the file's range if another scale turns up */}
							<input
								id="import-min-score"
								type="range"
								min={0}
								max={1}
								step={0.05}
								value={minScore}
								onChange={(e) => setMinScore(Number(e.target.value))}
							/>
							<output htmlFor="import-min-score" className="pn-num">
								{minScore.toFixed(2)}
							</output>
						</div>
						<p className="pn-meta co-found-note">
							{detections.kept} of {detections.total} detections kept, one count per class.
						</p>
					</section>
				)}

				{parsed.skipped.length > 0 && (
					<section className="pn-sec">
						<h3 className="pn-sec-h">
							Can't be used <span className="pn-count">{parsed.skipped.length}</span>
						</h3>
						<ul className="co-skipped">
							{parsed.skipped.slice(0, 20).map((s) => (
								<li key={s.index}>
									Feature {s.index + 1}: {s.reason}
								</li>
							))}
							{parsed.skipped.length > 20 && <li>…and {parsed.skipped.length - 20} more</li>}
						</ul>
					</section>
				)}
			</div>
			<div className="pn-foot co-foot">
				<button type="button" className="pn-btn" disabled={saving} onClick={onDone}>
					Cancel
				</button>
				<button type="button" className="pn-btn pn-btn-primary" disabled={saving || nothing} onClick={save}>
					{saving ? "Importing…" : "Import"}
				</button>
			</div>
		</div>
	);
}

export default ImportPreview;
