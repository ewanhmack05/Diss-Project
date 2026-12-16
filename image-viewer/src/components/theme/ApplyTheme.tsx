import { useLayoutEffect } from "react";
import { useThemeContext } from "../../context/ChoicePreference";
import { themeShown } from "./theme";

// Puts the theme on the page's root, which palette.css swaps its colours on -
// so dialogs and toasts, outside the viewer, follow it too.
function ApplyTheme() {
	const { view: choice } = useThemeContext();
	useLayoutEffect(() => {
		const system = window.matchMedia("(prefers-color-scheme: light)");
		const root = document.documentElement;
		const apply = () => {
			root.dataset.theme = themeShown(choice, system.matches);
		};
		apply();
		system.addEventListener("change", apply);
		return () => {
			system.removeEventListener("change", apply);
			delete root.dataset.theme;
		};
	}, [choice]);
	return null;
}

export default ApplyTheme;
