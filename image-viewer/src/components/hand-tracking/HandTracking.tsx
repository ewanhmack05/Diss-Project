import { lazy, Suspense } from "react";
import { useHandTracking } from "./handTrackingSwitch";
import type { HandTrackingProps } from "./HandTrackingSession";

const HandTrackingSession = lazy(() => import("./HandTrackingSession"));

// Draw on the map with a pinch, seen by a webcam pointed at the projected
// image. See docs/hand-tracking.md.
function HandTracking(props: HandTrackingProps) {
	const on = useHandTracking();
	if (!on) return null;
	return (
		<Suspense fallback={null}>
			<HandTrackingSession {...props} />
		</Suspense>
	);
}

export default HandTracking;
