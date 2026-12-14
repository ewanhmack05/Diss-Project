import { useEffect, useRef, useState, type CSSProperties } from "react";
import Icon from "../../icons/Icon";
import moreSvg from "../../icons/more.svg?raw";

interface MenuItem {
	label: string;
	onSelect: () => void;
	danger?: boolean;
	disabled?: boolean;
}

// Roughly how tall a short menu is - past the bottom of the screen it opens upwards.
const OPENS_UP_WITHIN_PX = 160;

// The "more" button and its menu. Fixed to the screen so a panel's scrolling
// body can't clip it.
function MoreMenu({ label, items }: { label: string; items: MenuItem[] }) {
	const [place, setPlace] = useState<CSSProperties | null>(null);
	const wrap = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!place) return;
		const close = () => setPlace(null);
		const onPointerDown = (event: PointerEvent) => {
			if (!wrap.current?.contains(event.target as Node)) close();
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") close();
		};
		document.addEventListener("pointerdown", onPointerDown);
		document.addEventListener("keydown", onKeyDown);
		window.addEventListener("resize", close);
		return () => {
			document.removeEventListener("pointerdown", onPointerDown);
			document.removeEventListener("keydown", onKeyDown);
			window.removeEventListener("resize", close);
		};
	}, [place]);

	const toggle = (button: HTMLButtonElement) => {
		if (place) return setPlace(null);
		const rect = button.getBoundingClientRect();
		const right = window.innerWidth - rect.right;
		const up = rect.bottom + OPENS_UP_WITHIN_PX > window.innerHeight;
		setPlace(up ? { right, bottom: window.innerHeight - rect.top + 4 } : { right, top: rect.bottom + 4 });
	};

	return (
		<div ref={wrap}>
			<button type="button" className={`pn-ib${place ? " on" : ""}`} aria-label={label} aria-haspopup="menu" aria-expanded={!!place} onClick={(event) => toggle(event.currentTarget)}>
				<Icon svg={moreSvg} size={16} />
			</button>
			{place && (
				<ul className="pn-menu" role="menu" style={place}>
					{items.map((item) => (
						<li key={item.label} role="none">
							<button
								type="button"
								role="menuitem"
								className={item.danger ? "danger" : undefined}
								disabled={item.disabled}
								onClick={() => {
									setPlace(null);
									item.onSelect();
								}}
							>
								{item.label}
							</button>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}

export default MoreMenu;
export type { MenuItem };
