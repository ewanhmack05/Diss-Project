import type { CSSProperties, PointerEvent } from "react";
import { handleOnTop, moveHandle, nearestHandle, type RangeHandle, type SliceRange } from "./sliceRange";

interface SliceRangeBarProps {
	range: SliceRange;
	count: number;
	onChange: (range: SliceRange) => void;
}

// Two native range inputs on one bar, so each handle keeps the browser's own
// keyboard steps, focus and screen reader value. The inputs let presses
// through to the bar except on their handles (see DepthPanel.css).
function SliceRangeBar({ range, count, onChange }: SliceRangeBarProps) {
	const top = Math.max(1, count - 1);
	const onTop = handleOnTop(range, count);
	const move = (handle: RangeHandle, value: number) => {
		const next = moveHandle(range, handle, value, count);
		if (next.firstSlice !== range.firstSlice || next.lastSlice !== range.lastSlice) onChange(next);
	};
	// A press on the bar between or beyond the handles brings the closer one there.
	const onBarDown = (event: PointerEvent<HTMLDivElement>) => {
		if (event.target !== event.currentTarget || event.button !== 0) return;
		// :disabled also covers the fieldset Present locks.
		if (event.currentTarget.querySelector("input")?.matches(":disabled")) return;
		const box = event.currentTarget.getBoundingClientRect();
		const value = ((event.clientX - box.left) / box.width) * top;
		move(nearestHandle(range, value), value);
	};
	const style = {
		"--range-from": `${(range.firstSlice / top) * 100}%`,
		"--range-to": `${(range.lastSlice / top) * 100}%`,
	} as CSSProperties;

	return (
		<div className="depth-panel-range" style={style} onPointerDown={onBarDown}>
			{(["first", "last"] as const).map((handle) => (
				<input
					key={handle}
					type="range"
					min={0}
					max={count - 1}
					value={handle === "first" ? range.firstSlice : range.lastSlice}
					aria-label={handle === "first" ? "First slice drawn" : "Last slice drawn"}
					aria-valuetext={`Slice ${(handle === "first" ? range.firstSlice : range.lastSlice) + 1} of ${count}`}
					className={onTop === handle ? "depth-panel-range-top" : undefined}
					onChange={(event) => {
						const value = Number(event.target.value);
						if (Number.isFinite(value)) move(handle, value);
					}}
				/>
			))}
		</div>
	);
}

export default SliceRangeBar;
