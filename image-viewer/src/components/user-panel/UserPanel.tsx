import { useState } from "react";
import { useAuthContext } from "../../context/AuthContext";
import { useDialogContext } from "../../context/DialogContext";
import { useGalleryViewContext, useMessagesViewContext } from "../../context/ChoicePreference";
import WheelSettings from "../shortcut-wheel/WheelSettings";
import EditDetails from "./EditDetails";
import "./UserPanel.css";

type UserTab = "account" | "wheel";

const TABS: { id: UserTab; label: string }[] = [
	{ id: "account", label: "Account" },
	{ id: "wheel", label: "Wheel" },
];

// Everything about you rather than the slide. Account: who you're signed in
// as, switching user or signing out. Wheel: your right-click shortcuts. The
// tab is kept here rather than in the toolbar's context - it's your own, so
// Present doesn't follow the host's.
function UserPanel() {
	const [tab, setTab] = useState<UserTab>("account");
	return (
		<div className="user-panel-wrap">
			<div className="user-panel-tabs" role="tablist" aria-label="User">
				{TABS.map(({ id, label }) => (
					<button
						key={id}
						type="button"
						role="tab"
						aria-selected={tab === id}
						className={`user-panel-tab${tab === id ? " user-panel-tab--active" : ""}`}
						onClick={() => setTab(id)}
					>
						{label}
					</button>
				))}
			</div>
			<div className="user-panel themed-scroll" role="tabpanel">
				{tab === "account" ? <Account /> : <WheelSettings />}
			</div>
		</div>
	);
}

function Account() {
	const { user, signOut, switchUser, signIn, changePassword, deactivateAccount } = useAuthContext();
	const { showDialog } = useDialogContext();
	const [editing, setEditing] = useState(false);
	const [deactivating, setDeactivating] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	if (editing) return <EditDetails onDone={() => setEditing(false)} />;

	const deactivate = () => {
		if (!deactivateAccount) return;
		setDeactivating(true);
		setProblem(null);
		// On success the whole viewer goes to the deactivated screen, so only a
		// problem comes back here.
		deactivateAccount().then((message) => {
			setDeactivating(false);
			setProblem(message);
		});
	};

	const confirmDeactivate = () =>
		showDialog({
			title: "Deactivate your account?",
			message:
				"You'll be signed out and won't be able to sign in again. What you've made and sent stays, under your name, and people see you as deactivated. Only an admin can turn it back on.",
			actions: [{ label: "Deactivate account", variant: "danger", onClick: deactivate }, { label: "Cancel" }],
		});
	return (
		<>
			<section className="user-panel-section" aria-labelledby="user-panel-you">
				<h3 id="user-panel-name" className="user-panel-name">
					You
					{/* A guest has no account to edit. */}
					{!user.guest && (
						<button type="button" className="user-panel-edit" onClick={() => setEditing(true)}>
							Edit Details
						</button>
					)}
				</h3>
				<h3 id="user-panel-name" className="user-panel-heading">
					Name: {user.name}
				</h3>
				<h3 id="user-panel-username" className="user-panel-heading">
					{user.guest ? `Guest User` : `Username: ${user.username}`}
				</h3>
				<h3 id="user-panel-email" className="user-panel-heading">
					Email: {user.email}
				</h3>
				<div className="user-panel-buttons">
					{user.guest ? (
						<>
							<button type="button" className="user-panel-button" onClick={() => signIn(false)}>
								Sign in
							</button>
							<button type="button" className="user-panel-button" onClick={signOut}>
								Leave
							</button>
						</>
					) : (
						<>
							<button
								type="button"
								className="user-panel-button"
								onClick={changePassword}
								title="Opens Keycloak's password page, then brings you back here"
							>
								Change password
							</button>
							<button type="button" className="user-panel-button" onClick={switchUser}>
								Switch user
							</button>
							<button type="button" className="user-panel-button" onClick={signOut}>
								Sign out
							</button>
						</>
					)}
				</div>
				{!user.guest && deactivateAccount && (
					<>
						<button type="button" className="user-panel-button user-panel-button--danger" onClick={confirmDeactivate} disabled={deactivating}>
							{deactivating ? "Deactivating…" : "Deactivate account"}
						</button>
						{problem && (
							<p className="user-panel-error" role="alert">
								{problem}
							</p>
						)}
					</>
				)}
			</section>
			<Preferences />
		</>
	);
}

// Your own settings that aren't the wheel. Saved for you (see context/ChoicePreference.tsx).
function Preferences() {
	const { view, setView } = useGalleryViewContext();
	const messages = useMessagesViewContext();
	return (
		<section className="user-panel-section" aria-labelledby="user-panel-preferences">
			<h3 id="user-panel-preferences" className="pn-sec-h">
				Preferences
			</h3>
			<div className="user-panel-pref">
				<span id="user-panel-gallery-view">Gallery view</span>
				<div className="pn-seg" role="group" aria-labelledby="user-panel-gallery-view">
					<button type="button" aria-pressed={view === "cards"} onClick={() => setView("cards")}>
						Cards
					</button>
					<button type="button" aria-pressed={view === "filmstrip"} onClick={() => setView("filmstrip")}>
						Filmstrip
					</button>
				</div>
			</div>
			<div className="user-panel-pref">
				<span id="user-panel-messages-view">Messages</span>
				<div className="pn-seg" role="group" aria-labelledby="user-panel-messages-view">
					<button type="button" aria-pressed={messages.view === "compact"} onClick={() => messages.setView("compact")}>
						Compact
					</button>
					<button
						type="button"
						aria-pressed={messages.view === "expanded"}
						title="The list and the chat side by side"
						onClick={() => messages.setView("expanded")}
					>
						Expanded
					</button>
				</div>
			</div>
		</section>
	);
}

export default UserPanel;
