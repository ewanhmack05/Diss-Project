import type { ReactNode } from "react";
import Icon from "../../../icons/Icon";
import chevronLeftSvg from "../../../icons/chevron-left.svg?raw";
import "./SavedCountList.css";

// Back to the Saved list, with the page's own more menu on the right.
function BackBar({ onBack, children }: { onBack: () => void; children?: ReactNode }) {
	return (
		<div className="cc-back">
			<button type="button" className="pn-btn cc-small" onClick={onBack}>
				<Icon svg={chevronLeftSvg} size={12} />
				Saved
			</button>
			{children}
		</div>
	);
}

export default BackBar;
