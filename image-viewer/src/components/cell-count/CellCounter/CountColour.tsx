import ColourPicker from "../../colour-picker/ColourPicker";
import { useRightClickMenu } from "../../panel/RightClickMenu";
import { useCopyText } from "../../panel/useCopyText";
import { countColourItems } from "../countMenus";

interface CountColourProps {
	of: "dot" | "box";
	value: string;
	onChange: (colour: string) => void;
	// The other one's colour, when there is one.
	match?: string;
}

// The dot or box colour, with a right-click to copy it or match the other.
function CountColour({ of, value, onChange, match }: CountColourProps) {
	const copyText = useCopyText();
	const matching = match === undefined ? null : { name: of === "dot" ? "box" : "dot", onMatch: () => onChange(match) };
	const { onContextMenu, popup } = useRightClickMenu(`Options for the ${of} colour`, (target) =>
		// React passes on a right-click in the custom colour popup too.
		target.closest(".colour-picker-custom-panel") ? [] : countColourItems(value, matching, copyText),
	);
	return (
		<div onContextMenu={onContextMenu}>
			<ColourPicker value={value} onChange={onChange} />
			{popup}
		</div>
	);
}

export default CountColour;
