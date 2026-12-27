import { useNavigationContext } from "../../context/NavigationContext";
import { useSliceContext, type VolumeSettings } from "../../context/SliceContext";
import type { Block } from "./depthMenus";

// The block's settings and changing them, for the Depth tab and the 3D view.
function useBlock(): Block {
	const { slices, settings, changeSettings, resetCamera } = useSliceContext();
	const { following, mode, breakAway } = useNavigationContext();
	// Under Follow the block's the host's - changing it yourself breaks away.
	const yourOwnMove = () => {
		if (following && mode === "follow") breakAway();
	};
	return {
		settings,
		count: slices.length,
		// In Present the host moves everyone - the same lock as panning.
		locked: following && mode === "present",
		onChange: changeSettings,
		onCut: (change: Partial<VolumeSettings>) => {
			yourOwnMove();
			changeSettings(change);
		},
		onResetView: () => {
			yourOwnMove();
			resetCamera();
		},
	};
}

export { useBlock };
