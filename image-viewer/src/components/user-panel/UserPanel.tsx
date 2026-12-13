import { useState } from "react";
import { useAuthContext } from "../../context/AuthContext";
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
	const { user, signOut, switchUser, signIn, changePassword } = useAuthContext();
	const [editing, setEditing] = useState(false);
	if (editing) return <EditDetails onDone={() => setEditing(false)} />;
	return (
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
						<button type="button" className="user-panel-button" onClick={changePassword} title="Opens Keycloak's password page, then brings you back here">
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
		</section>
	);
}

export default UserPanel;
