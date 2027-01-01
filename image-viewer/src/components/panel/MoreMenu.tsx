import { useCallback, useRef, useState } from "react";
import Icon from "../../icons/Icon";
import moreSvg from "../../icons/more.svg?raw";
import type { Size } from "../colour-picker/popupPosition";
import Menu from "./Menu";
import type { MenuItem } from "./menuItems";
import { censorText } from "../../textFilter";

// The "more" button and its menu. Fixed to the screen so a panel's scrolling
// body can't clip it.
function MoreMenu({ label, items }: { label: string; items: MenuItem[] }) {
	const [opener, setOpener] = useState<HTMLButtonElement | null>(null);
	const button = useRef<HTMLButtonElement>(null);
	const anchor = useCallback(({ width }: Size) => {
		const { top, bottom, right } = button.current!.getBoundingClientRect();
		return { top, bottom, left: right - width };
	}, []);
	const close = useCallback(() => setOpener(null), []);

	return (
		<div>
			<button
				ref={button}
				type="button"
				className={`pn-ib${opener ? " on" : ""}`}
				aria-label={censorText(label)}
				aria-haspopup="menu"
				aria-expanded={!!opener}
				onClick={(event) => setOpener(opener ? null : event.currentTarget)}
			>
				<Icon svg={moreSvg} size={16} />
			</button>
			{opener && <Menu label={label} items={items} anchor={anchor} opener={opener} openerToggles onClose={close} />}
		</div>
	);
}

export default MoreMenu;
export type { MenuItem };
