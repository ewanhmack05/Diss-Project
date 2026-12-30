import { MOST_MAX_EDITORS } from "../components/realtime/sessionSize";

// The test accounts' password, set for the build while the study runs. It turns
// the study on: invite links go to the start page first, which shows it. Anyone
// can read it out of the built page, so it can't be used for anything else.
const STUDY_PASSWORD: string = import.meta.env.VITE_STUDY_PASSWORD ?? "";

// Everyone taking part has to be able to edit, so sessions start at the most
// there can be. Undefined leaves the usual number.
const STUDY_MAX_EDITORS = STUDY_PASSWORD ? MOST_MAX_EDITORS : undefined;

// The questionnaire on Microsoft Forms. Left empty, the page says to use the
// link they were sent.
const QUESTIONNAIRE_URL = "https://forms.cloud.microsoft/e/91HsHQweGU";

// The start page for someone opening an invite link.
function startPageLink(code: string, viewer: string): string {
	return `${viewer}start.html?invite=${encodeURIComponent(code)}`;
}

function codeIn(search: string): string | null {
	return new URLSearchParams(search).get("invite")?.trim() || null;
}

// Back to the same invite in the viewer. as is the name they were given, which
// takes them straight to signing in rather than to the start page again.
function sessionLink(code: string, username: string, viewer: string): string {
	return `${viewer}?invite=${encodeURIComponent(code)}&as=${encodeURIComponent(username)}`;
}

export { QUESTIONNAIRE_URL, STUDY_MAX_EDITORS, STUDY_PASSWORD, codeIn, sessionLink, startPageLink };
