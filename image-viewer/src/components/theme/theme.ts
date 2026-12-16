import type { ChoiceSpec } from "../../choicePreference";

// Your own setting, from the user panel. System follows the computer's.
type ThemeChoice = "dark" | "light" | "system";

const THEME: ChoiceSpec<ThemeChoice> = { key: "theme", choices: ["dark", "light", "system"], fallback: "dark" };

function themeShown(choice: ThemeChoice, systemIsLight: boolean): "dark" | "light" {
	if (choice === "system") return systemIsLight ? "light" : "dark";
	return choice;
}

export { THEME, themeShown };
export type { ThemeChoice };
