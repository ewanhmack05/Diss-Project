import { useState, type ReactNode } from "react";
import { usePanelLayout } from "../panel/PanelContext";
import Icon from "../../icons/Icon";
import chevronDownSvg from "../../icons/chevron-down.svg?raw";
import chevronRightSvg from "../../icons/chevron-right.svg?raw";
import "./CellCountPanel.css";

interface CountSectionProps {
	title?: ReactNode;
	// Folds away - starts folded when the panel shares its edge.
	fold?: boolean;
	className?: string;
	children: ReactNode;
}

// One section of a cell count view - a column of its own when docked wide.
function CountSection({ title, fold = false, className, children }: CountSectionProps) {
	const compact = usePanelLayout().endsWith("compact");
	const [open, setOpen] = useState<boolean | null>(null);
	const shown = !fold || (open ?? !compact);
	return (
		<section className={`pn-col pn-sec cc-sec${className ? ` ${className}` : ""}`}>
			{title && (
				<h3 className="pn-sec-h">
					{fold ? (
						<button type="button" className="pn-fold" aria-expanded={shown} onClick={() => setOpen(!shown)}>
							<Icon svg={shown ? chevronDownSvg : chevronRightSvg} size={10} />
							{title}
						</button>
					) : (
						title
					)}
				</h3>
			)}
			{shown && children}
		</section>
	);
}

export default CountSection;
