import { useAuthContext } from "../../context/AuthContext";
import WheelSettings from "../shortcut-wheel/WheelSettings";
import "./UserPanel.css";

// Everything about you rather than the slide: who you're signed in as,
// switching user or signing out, and your own settings.
function UserPanel() {
	const { user, signOut, switchUser, signIn } = useAuthContext();
	return (
		<div className="user-panel themed-scroll">
			<section className="user-panel-section" aria-labelledby="user-panel-you">
				<h3 id="user-panel-you" className="user-panel-heading">
					You
				</h3>
				<p className="user-panel-name">{user.name}</p>
				<p className="user-panel-detail">{user.guest ? "Here as a guest, for this one session" : user.username && `Signed in as ${user.username}`}</p>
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
			<WheelSettings />
		</div>
	);
}

export default UserPanel;
