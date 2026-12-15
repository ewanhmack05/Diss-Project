import { useCallback, useMemo, useState } from "react";
import type { CellCount } from "../../../interfaces/CellCount";

interface CountPicks {
	// Kept with the count itself, so picks on other pages still know their group.
	picked: ReadonlyMap<string, CellCount>;
	toggle: (cellCount: CellCount) => void;
	addAll: (cellCounts: readonly CellCount[]) => void;
	clear: () => void;
}

// Counts picked in Saved, for the Groups tab - the panel holds them so they
// carry between the two.
function useCountPicks(): CountPicks {
	const [picked, setPicked] = useState<ReadonlyMap<string, CellCount>>(new Map());
	const toggle = useCallback(
		(cellCount: CellCount) =>
			setPicked((current) => {
				const next = new Map(current);
				if (!next.delete(cellCount.id)) next.set(cellCount.id, cellCount);
				return next;
			}),
		[],
	);
	const addAll = useCallback(
		(cellCounts: readonly CellCount[]) =>
			setPicked((current) => {
				const next = new Map(current);
				for (const c of cellCounts) next.set(c.id, c);
				return next;
			}),
		[],
	);
	const clear = useCallback(() => setPicked(new Map()), []);
	return useMemo(() => ({ picked, toggle, addAll, clear }), [picked, toggle, addAll, clear]);
}

export default useCountPicks;
export type { CountPicks };
