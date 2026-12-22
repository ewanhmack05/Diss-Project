import { useEffect, useLayoutEffect } from "react";
import { browserStorage } from "../../choicePreference";
import { useThemeContext } from "../../context/ChoicePreference";
import { applyTheme, rememberTheme } from "./theme";

// On the page's root, so dialogs and toasts, outside the viewer, follow it too.
function ApplyTheme() {
	const { view: choice } = useThemeContext();
	useLayoutEffect(() => applyTheme(choice), [choice]);
	useEffect(() => rememberTheme(browserStorage(false), choice), [choice]);
	return null;
}

export default ApplyTheme;
