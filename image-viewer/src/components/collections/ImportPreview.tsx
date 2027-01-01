import { useState } from "react";
import type { Collection } from "../../context/CollectionContext";
import { useEmitEvent } from "../../context/EventContext";
import { useRightClickMenu } from "../panel/RightClickMenu";
import { useCopyText } from "../panel/useCopyText";
import { ShapeTools, type ShapeTool } from "../annotation/Tools";
import { parseCellCountDots } from "../cell-count/CellCountDots";
import type { ParsedImport } from "./collectionGeoJson";
import { skippedItems, skippedLine } from "./collectionMenus";
import { useCollectionFiles } from "./useCollectionFiles";
import { censorText } from "../../textFilter";

interface ImportPreviewProps {
	target: Collection;
	fileName: string;
	parsed: ParsedImport;
	onDone: () => void;
}

// Shown once a file's been read, before anything's saved - what's in it,
// what can't be used, and where it's going.
function ImportPreview({ target, fileName, parsed, onDone }: ImportPreviewProps) {
	const { importInto } = useCollectionFiles();
	const emit = useEmitEvent();
	const [saving, setSaving] = useState(false);
	const copyText = useCopyText();
	const { onContextMenu, popup } = useRightClickMenu("Options for what can't be used", skippedItems(parsed.skipped, copyText));

	const shapes = new Map<ShapeTool, number>();
	for (const a of parsed.annotations) shapes.set(a.shape, (shapes.get(a.shape) ?? 0) + 1);
	const dots = parsed.cellCounts.reduce((sum, c) => sum + parseCellCountDots(c.dots).length, 0);
	const nothing = [parsed.annotations, parsed.cellCounts, parsed.groups, parsed.cellCountGroups ?? []].every((list) => list.length === 0);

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
			<div className="pn-cols co-scroll">
				<section className="pn-col pn-sec">
					<h3 className="pn-sec-h">Import GeoJSON</h3>
					<p className="co-file" title={fileName}>
						{fileName}
					</p>
					<p className="pn-note">
						<span>
							Into <strong>{censorText(target.collectionName)}</strong>
						</span>
					</p>
				</section>

				<section className="pn-col pn-sec">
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
								<span className="pn-meta"> ({parsed.groups.map((g) => censorText(g.name)).join(", ")})</span>
							</li>
						)}
						{!!parsed.cellCountGroups?.length && (
							<li>
								{parsed.cellCountGroups.length} {parsed.cellCountGroups.length === 1 ? "cell count group" : "cell count groups"}
								<span className="pn-meta"> ({parsed.cellCountGroups.map((g) => censorText(g.name)).join(", ")})</span>
							</li>
						)}
					</ul>
					<p className="pn-meta co-found-note">
						{nothing ? "Nothing in this file can be added." : "Added as new, saved by you. Read as slide pixels from the top left."}
					</p>
				</section>

				{parsed.skipped.length > 0 && (
					<section className="pn-col pn-sec" onContextMenu={onContextMenu}>
						<h3 className="pn-sec-h">
							Can't be used <span className="pn-count">{parsed.skipped.length}</span>
						</h3>
						<ul className="co-skipped">
							{parsed.skipped.slice(0, 20).map((s) => (
								<li key={s.index}>{skippedLine(s)}</li>
							))}
							{parsed.skipped.length > 20 && <li>…and {parsed.skipped.length - 20} more</li>}
						</ul>
						{popup}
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
