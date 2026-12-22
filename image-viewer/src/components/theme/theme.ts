import { readSavedChoice, writeSavedChoice, type ChoiceSpec } from "../../choicePreference";

// Your own setting, from the user panel. System follows the computer's.
type ThemeChoice = "dark" | "light" | "system";

const THEME: ChoiceSpec<ThemeChoice> = { key: "theme", choices: ["dark", "light", "system"], fallback: "dark" };

function themeShown(choice: ThemeChoice, systemIsLight: boolean): "dark" | "light" {
	if (choice === "system") return systemIsLight ? "light" : "dark";
	return choice;
}

// Puts the theme on the page's root, which palette.css swaps its colours on,
// and keeps it right if the computer's changes. Returns what stops it.
function applyTheme(choice: ThemeChoice, onShown?: (shown: "dark" | "light") => void): () => void {
	const system = window.matchMedia("(prefers-color-scheme: light)");
	const root = document.documentElement;
	const apply = () => {
		const shown = themeShown(choice, system.matches);
		root.dataset.theme = shown;
		onShown?.(shown);
	};
	apply();
	system.addEventListener("change", apply);
	return () => {
		system.removeEventListener("change", apply);
		delete root.dataset.theme;
	};
}

// The theme last used in this browser, whoever's it was - for the
// documentation page, which has no one signed in to ask for theirs.
const LAST_USED = "last-used";

function rememberTheme(storage: Storage | undefined, choice: ThemeChoice): void {
	writeSavedChoice(THEME, storage, LAST_USED, { value: choice, unsynced: false });
}

function lastTheme(storage: Storage | undefined): ThemeChoice {
	return readSavedChoice(THEME, storage, LAST_USED)?.value ?? THEME.fallback;
}

export { THEME, applyTheme, lastTheme, rememberTheme, themeShown };
export type { ThemeChoice };
