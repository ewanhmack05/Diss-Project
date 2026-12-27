import { useMemo } from "react";
import { useAnnotationGroupContext } from "../../../context/AnnotationGroupContext";
import { useAnnotationStoreContext } from "../../../context/AnnotationStoreContext";
import { useLayersContext } from "../../../context/LayersContext";
import { UNGROUPED, groupsIn, toggledOnly } from "../../collections/map/layers";
import type { MenuItem } from "../../panel/menuItems";
import { onlyOnMapItems } from "../annotationMenus";

// "Only Glands on the map" for a group's menu, the same as its chip on the On
// the map tab has. A null id is Ungrouped.
function useOnlyOnMap(): (id: string | null, name: string) => MenuItem[] {
	const { annotations } = useAnnotationStoreContext();
	const { groups } = useAnnotationGroupContext();
	const { hidden, setRow } = useLayersContext();
	const row = useMemo(() => groupsIn(annotations, groups), [annotations, groups]);
	return (id, name) => {
		const key = id ?? UNGROUPED;
		return onlyOnMapItems(row, hidden.groups, key, id === null ? "ungrouped" : name, () => setRow("groups", (current) => toggledOnly(row, current, key)));
	};
}

export { useOnlyOnMap };
