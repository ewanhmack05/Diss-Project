import { useEffect, useLayoutEffect, useState } from "react";
import { browserStorage } from "../choicePreference";
import { useCopyText } from "../components/panel/useCopyText";
import { applyTheme, lastTheme } from "../components/theme/theme";
import SharedPicture from "./SharedPicture";
import { QUESTIONNAIRE_URL, STUDY_PASSWORD, codeIn, sessionLink } from "./study";
import { pickName, rememberedName, rememberName } from "./testNames";
import "./StartPage.css";

const TASKS = [
	{ title: "Draw a shape", how: "Open Annotations, choose Draw, and give it a label too." },
	{ title: "Watch for someone else's change", how: "Keep Annotations open, as shapes only show while it is. New ones appear on their own if anyone else is in the session." },
	{ title: "Change a shape you didn't make", how: "Move it, or give it another colour." },
	{ title: "Find out who changed what", how: "Open Collections, then its History tab." },
	{ title: "Undo a change", how: "Pick one in the history, yours or not, and choose Put back." },
];

// Where people taking part in the feedback study start - see docs/study.md.
function StartPage() {
	const code = codeIn(window.location.search);
	useLayoutEffect(() => applyTheme(lastTheme(browserStorage(false))), []);

	return (
		<div className="start">
			<main className="start-column">
				<header className="start-top">
					<div className="start-intro">
						<h1>Try the shared viewer</h1>
						<p>
							Several people can draw on the same large picture at once. Every change is kept, and any of them can be undone. Trying it takes 10 to
							20 minutes, and you can stop whenever you like by closing the tab.
						</p>
					</div>
					<SharedPicture />
				</header>
				{code ? <TryIt code={code} /> : <NoCode />}
				<Questionnaire heading={code ? "4. Tell me what you thought" : "Questionnaire"} />
				<footer>Questions first? The contact details are on the information sheet you were sent with the link to this page.</footer>
			</main>
		</div>
	);
}

function TryIt({ code }: { code: string }) {
	const copyText = useCopyText();
	const [person, setPerson] = useState(() => rememberedName(browserStorage(false)) ?? pickName());
	useEffect(() => rememberName(browserStorage(false), person), [person]);

	return (
		<div className="start-steps">
			<div className="start-card start-sign-in">
				<section>
					<h2>1. Use this test name</h2>
					<div className="start-name" aria-live="polite">
						<div className="start-name-shown">{person.name}</div>
						<div className="start-sign-in-row">
							<span>
								Username <strong>{person.username}</strong>
							</span>
							<button type="button" className="pn-btn" onClick={() => copyText(person.username, "the username")}>
								Copy username
							</button>
						</div>
						<div className="start-sign-in-row">
							<span>
								Password <strong>{STUDY_PASSWORD}</strong>
							</span>
							<button type="button" className="pn-btn" onClick={() => copyText(STUDY_PASSWORD, "the password")}>
								Copy password
							</button>
						</div>
					</div>
					<p>This page remembers your name if you come back in the same browser.</p>
					<button type="button" className="start-link" onClick={() => setPerson(pickName(person))}>
						Give me a different name
					</button>
				</section>
				<section>
					<h2>2. Open the session and sign in</h2>
					<p>
						Your username is filled in for you. Paste in the password, sign in, then choose <strong>Join session</strong>.
					</p>
					<a className="pn-btn pn-btn-primary" href={sessionLink(code, person.username, import.meta.env.BASE_URL)} target="_blank" rel="noopener">
						Open the shared session
					</a>
					<p>It opens in a new tab, so you can come back to this one for the list.</p>
				</section>
			</div>
			<section className="start-tasks">
				<h2>3. Things to try</h2>
				<p>
					In any order, and skip any you like. There are no right answers: it's the software being tested, not you. The buttons are along the bottom of
					the viewer, and pointing at one shows its name.
				</p>
				<ul>
					{TASKS.map(({ title, how }) => (
						<li key={title}>
							<strong>{title}</strong>
							<span>{how}</span>
						</li>
					))}
				</ul>
				<p>Please don't type your real name or any personal details. What you do is saved under the test name, and wiped when the study ends.</p>
			</section>
		</div>
	);
}

function NoCode() {
	return (
		<section className="start-card start-no-code">
			<h2>This link is missing its session code</h2>
			<p>
				Open the link you were sent again and check it was copied in full. If it still doesn't work, ask whoever sent it for a new one. You can still
				fill in the questionnaire without trying the viewer.
			</p>
		</section>
	);
}

function Questionnaire({ heading }: { heading: string }) {
	return (
		<section className="start-card start-questionnaire">
			<div>
				<h2>{heading}</h2>
				<p>It's anonymous and takes 5 to 10 minutes. Leave your test name out of your answers, so they can't be matched to what you did here.</p>
			</div>
			{QUESTIONNAIRE_URL ? (
				<a className="pn-btn pn-btn-primary" href={QUESTIONNAIRE_URL} target="_blank" rel="noopener noreferrer">
					Open the questionnaire
				</a>
			) : (
				<strong>Its link is in the message that had the link to this page.</strong>
			)}
		</section>
	);
}

export default StartPage;
