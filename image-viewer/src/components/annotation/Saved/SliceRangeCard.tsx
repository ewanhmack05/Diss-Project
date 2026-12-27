import { useEffect, useRef, useState } from "react";
import { useAnnotationStoreContext } from "../../../context/AnnotationStoreContext";
import { useSliceContext } from "../../../context/SliceContext";
import type { Annotation, SliceRange } from "../../../interfaces/Annotation";
import { debounce } from "../../realtime/realtime";
import { TEXT_SAVE_MS } from "../../realtime/autosave";
import { rangeFromInputs } from "../../depth/markers";
import { useRightClickMenu } from "../../panel/RightClickMenu";
import { sliceMenuItems } from "../annotationMenus";

interface SliceRangeCardProps {
	annotation: Annotation;
	changeSet: string;
}

const same = (a: SliceRange, b: SliceRange) => a.sliceFrom === b.sliceFrom && a.sliceTo === b.sliceTo;

// Which slices of a volume it's on, in the Saved edit form: a 3D marker made
// deeper, or a shape put on every slice or back on one. Saves as it changes,
// like the rest of the form, once the numbers make sense.
function SliceRangeCard({ annotation, changeSet }: SliceRangeCardProps) {
	const { moveToSlices } = useAnnotationStoreContext();
	const { volume, slices, current } = useSliceContext();
	const count = slices.length;
	const stored: SliceRange = { sliceFrom: annotation.sliceFrom ?? null, sliceTo: annotation.sliceTo ?? null };
	// Shown from 1, like the slider. Kept as typed, so a half-typed number
	// isn't snapped back.
	const [from, setFrom] = useState(String((stored.sliceFrom ?? current) + 1));
	const [to, setTo] = useState(String((stored.sliceTo ?? current) + 1));
	const sentRef = useRef(stored);
	const moveRef = useRef(moveToSlices);
	useEffect(() => {
		moveRef.current = moveToSlices;
	});

	const [send] = useState(() =>
		debounce((range: SliceRange) => {
			if (same(range, sentRef.current)) return;
			sentRef.current = range;
			moveRef.current(annotation.id, range, changeSet);
		}, TEXT_SAVE_MS),
	);
	useEffect(() => () => send.flush(), [send]);

	// Someone else moved it - follow, unless it's our own move coming back.
	const { sliceFrom, sliceTo } = annotation;
	useEffect(() => {
		const now: SliceRange = { sliceFrom: sliceFrom ?? null, sliceTo: sliceTo ?? null };
		if (same(now, sentRef.current)) return;
		sentRef.current = now;
		if (now.sliceFrom !== null) setFrom(String(now.sliceFrom + 1));
		if (now.sliceTo !== null) setTo(String(now.sliceTo + 1));
	}, [sliceFrom, sliceTo]);

	const everySlice = stored.sliceFrom === null;
	const range = rangeFromInputs(from, to, count);

	const typed = (nextFrom: string, nextTo: string) => {
		setFrom(nextFrom);
		setTo(nextTo);
		const next = rangeFromInputs(nextFrom, nextTo, count);
		if (next) send(next);
	};

	// Straight away, in place of anything typed that's still waiting.
	const moveNow = (next: SliceRange) => {
		send.cancel();
		if (next.sliceFrom !== null) setFrom(String(next.sliceFrom + 1));
		if (next.sliceTo !== null) setTo(String(next.sliceTo + 1));
		if (same(next, sentRef.current)) return;
		sentRef.current = next;
		moveToSlices(annotation.id, next, changeSet);
	};

	const { onContextMenu, popup } = useRightClickMenu(
		`Slices for ${annotation.label}`,
		// From what's in the boxes, once it makes sense.
		() => sliceMenuItems(everySlice ? stored : (range ?? stored), current, moveNow),
	);

	if (!volume) return null;

	return (
		<section className="pn-col pn-sec" onContextMenu={onContextMenu}>
			<h3 className="pn-sec-h">Slices</h3>
			<label className="an-check">
				<input type="checkbox" checked={everySlice} onChange={(e) => moveNow(e.target.checked ? { sliceFrom: null, sliceTo: null } : { sliceFrom: current, sliceTo: current })} />
				On every slice
			</label>
			{!everySlice && (
				<div className="an-fields sv-slices">
					<label className="an-field">
						From
						<input type="number" className="pn-field" min={1} max={count} value={from} onChange={(e) => typed(e.target.value, to)} aria-label="First slice" />
					</label>
					<label className="an-field">
						To
						<input type="number" className="pn-field" min={1} max={count} value={to} onChange={(e) => typed(from, e.target.value)} aria-label="Last slice" />
					</label>
				</div>
			)}
			{!everySlice && !range && <p className="pn-note warn an-hint">Slices 1 to {count} - keeping the last one saved.</p>}
			{popup}
		</section>
	);
}

export default SliceRangeCard;
