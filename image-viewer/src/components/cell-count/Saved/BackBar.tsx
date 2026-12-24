import Icon from "../../../icons/Icon";
import chevronLeftSvg from "../../../icons/chevron-left.svg?raw";
import MoreMenu, { type MenuItem } from "../../panel/MoreMenu";
import { RightClickRow } from "../../panel/RightClickMenu";
import "./SavedCountList.css";

// Back to the Saved list, with the page's own menu - from the more button on
// the right, or a right-click. name is what the page is about.
function BackBar({ onBack, name, menu }: { onBack: () => void; name: string; menu: MenuItem[] }) {
	return (
		<RightClickRow label={`Options for ${name}`} items={menu} className="cc-back">
			<button type="button" className="pn-btn cc-small" onClick={onBack}>
				<Icon svg={chevronLeftSvg} size={12} />
				Saved
			</button>
			<MoreMenu label={`More options for ${name}`} items={menu} />
		</RightClickRow>
	);
}

export default BackBar;
