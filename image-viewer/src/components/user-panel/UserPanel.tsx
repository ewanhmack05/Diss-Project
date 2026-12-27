import { useState } from "react";
import { useAuthContext } from "../../context/AuthContext";
import { useDialogContext } from "../../context/DialogContext";
import { useGalleryViewContext, useMessagesViewContext, useSmoothEdgesContext, useThemeContext } from "../../context/ChoicePreference";
import Icon from "../../icons/Icon";
import bookSvg from "../../icons/book.svg?raw";
import keySvg from "../../icons/key.svg?raw";
import pencilSvg from "../../icons/pencil.svg?raw";
import signOutSvg from "../../icons/sign-out.svg?raw";
import switchUserSvg from "../../icons/switch-user.svg?raw";
import { initials } from "../collections/history/history";
import MoreMenu from "../panel/MoreMenu";
import { PanelActions, usePanelLayout } from "../panel/PanelContext";
import { useRightClickMenu } from "../panel/RightClickMenu";
import { useCopyText } from "../panel/useCopyText";
import WheelSettings from "../shortcut-wheel/WheelSettings";
import { detailsItems, problemItems } from "./accountMenus";
import EditDetails from "./EditDetails";
import "./UserPanel.css";

type UserTab = "account" | "wheel";

// Everything about you rather than the slide. Account: who you're signed in
// as, your settings, switching user or signing out. Wheel: your right-click
// shortcuts. Along the top or bottom on its own it shows both. The tab is kept
// here rather than in the toolbar's context - it's your own, so Present
// doesn't follow the host's.
function UserPanel({ docsUrl }: { docsUrl?: string }) {
	const { user, signOut, switchUser, signIn, changePassword, deactivateAccount } = useAuthContext();
	const { showDialog } = useDialogContext();
	const layout = usePanelLayout();
	const [tab, setTab] = useState<UserTab>("account");
	const [editing, setEditing] = useState(false);
	const [deactivating, setDeactivating] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const copy = useCopyText();
	const detailsMenu = useRightClickMenu(
		"Options for your details",
		detailsItems(user, () => signIn(true), copy),
	);
	const problemMenu = useRightClickMenu("Options for this message", problemItems(problem, copy));
	const docsMenu = useRightClickMenu(
		"Options for Documentation",
		docsUrl ? [{ label: "Copy link", onSelect: () => copy(new URL(docsUrl, document.baseURI).href, "the link") }] : undefined,
	);
	// A guest has no account to edit.
	if (editing && !user.guest) return <EditDetails onDone={() => setEditing(false)} />;

	const deactivate = () => {
		if (!deactivateAccount) return;
		setTab("account");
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
				"You'll be signed out and won't be able to sign in again. What you've made and sent stays, under your name. Only an admin can turn it back on.",
			actions: [{ label: "Deactivate account", variant: "danger", onClick: deactivate }, { label: "Cancel" }],
		});

	const both = layout === "wide-full";
	// Sharing a side there's little height, so the account's buttons go in the menu.
	const inMenu = layout === "tall-compact";
	const menu = user.guest
		? []
		: [
				...(inMenu
					? [
							{ label: "Edit details", onSelect: () => setEditing(true) },
							{ label: "Change password", onSelect: changePassword },
							{ label: "Switch user", onSelect: switchUser },
						]
					: []),
				...(deactivateAccount
					? [
							{
								label: deactivating ? "Deactivating…" : "Deactivate account",
								onSelect: confirmDeactivate,
								danger: true,
								disabled: deactivating,
							},
						]
					: []),
			];

	const tabs = (
		<div className="pn-seg user-panel-tabs" role="group" aria-label="User">
			<button type="button" aria-pressed={tab === "account"} onClick={() => setTab("account")}>
				Account
			</button>
			<button type="button" aria-pressed={tab === "wheel"} onClick={() => setTab("wheel")}>
				Wheel
			</button>
		</div>
	);

	return (
		<div className="user-panel">
			{menu.length > 0 && (
				<PanelActions>
					<MoreMenu label="More account options" items={menu} />
				</PanelActions>
			)}
			{!both && (layout === "wide-compact" ? <PanelActions>{tabs}</PanelActions> : tabs)}
			<div className="user-panel-views">
				{(both || tab === "account") && (
					<div className="user-panel-view user-panel-view--account">
						<div className="user-panel-body">
							<section className="pn-sec" aria-labelledby="user-panel-you">
								<h3 id="user-panel-you" className="pn-sec-h">
									You
								</h3>
								<div onContextMenu={detailsMenu.onContextMenu}>
									<div className="user-panel-me">
										<span className="user-panel-avatar" aria-hidden="true">
											{initials(user.name)}
										</span>
										<span className="user-panel-name">{user.name}</span>
										{!user.guest && !inMenu && (
											<button type="button" className="pn-ib" title="Edit details" aria-label="Edit details" onClick={() => setEditing(true)}>
												<Icon svg={pencilSvg} size={16} />
											</button>
										)}
									</div>
									<dl className="user-panel-details">
										<dt>{user.guest ? "Account" : "Username"}</dt>
										<dd>{user.guest ? "Guest" : user.username}</dd>
										{user.email && (
											<>
												<dt>Email</dt>
												<dd title={user.email}>{user.email}</dd>
											</>
										)}
									</dl>
								</div>
								{detailsMenu.popup}
								{deactivating && <p className="pn-note user-panel-after">Deactivating your account…</p>}
								{problem && (
									<p className="pn-note user-panel-after user-panel-error" role="alert" onContextMenu={problemMenu.onContextMenu}>
										{problem}
									</p>
								)}
								{problemMenu.popup}
							</section>
							{!user.guest && !inMenu && (
								<section className="pn-sec" aria-labelledby="user-panel-sign-in">
									<h3 id="user-panel-sign-in" className="pn-sec-h">
										Sign-in
									</h3>
									<button
										type="button"
										className="user-panel-action"
										onClick={changePassword}
										title="Opens the password page, then brings you back here"
									>
										<Icon svg={keySvg} size={16} />
										Change password
									</button>
									<button type="button" className="user-panel-action" onClick={switchUser}>
										<Icon svg={switchUserSvg} size={16} />
										Switch user
									</button>
								</section>
							)}
							<Preferences />
							{docsUrl && (
								<section className="pn-sec" aria-labelledby="user-panel-help">
									<h3 id="user-panel-help" className="pn-sec-h">
										Help
									</h3>
									<a
										className="user-panel-action"
										href={docsUrl}
										target="_blank"
										rel="noreferrer"
										title="Opens in a new tab"
										onContextMenu={docsMenu.onContextMenu}
									>
										<Icon svg={bookSvg} size={16} />
										Documentation
									</a>
									{docsMenu.popup}
								</section>
							)}
						</div>
						<div className="pn-foot">
							{user.guest ? (
								<>
									<button type="button" className="pn-btn pn-btn-primary user-panel-grow" onClick={() => signIn(false)}>
										Sign in
									</button>
									<button type="button" className="pn-btn" onClick={signOut}>
										Leave
									</button>
								</>
							) : (
								<button type="button" className="pn-btn user-panel-grow" onClick={signOut}>
									<Icon svg={signOutSvg} size={16} />
									Sign out
								</button>
							)}
						</div>
					</div>
				)}
				{(both || tab === "wheel") && (
					<div className="user-panel-view">
						<div className="user-panel-body">
							<WheelSettings />
						</div>
					</div>
				)}
			</div>
		</div>
	);
}

interface PreferenceProps<T extends string> {
	label: string;
	value: T;
	options: { value: T; label: string; title?: string }[];
	onChange: (value: T) => void;
}

function Preference<T extends string>({ label, value, options, onChange }: PreferenceProps<T>) {
	return (
		<div className="user-panel-pref">
			<span>{label}</span>
			<div className="pn-seg" role="group" aria-label={label}>
				{options.map((option) => (
					<button key={option.value} type="button" aria-pressed={value === option.value} title={option.title} onClick={() => onChange(option.value)}>
						{option.label}
					</button>
				))}
			</div>
		</div>
	);
}

// Your own settings that aren't the wheel. Saved for you (see context/ChoicePreference.tsx).
function Preferences() {
	const theme = useThemeContext();
	const gallery = useGalleryViewContext();
	const messages = useMessagesViewContext();
	const smoothEdges = useSmoothEdgesContext();
	return (
		<section className="pn-sec user-panel-preferences" aria-labelledby="user-panel-preferences">
			<h3 id="user-panel-preferences" className="pn-sec-h">
				Preferences
			</h3>
			<Preference
				label="Theme"
				value={theme.view}
				options={[
					{ value: "dark", label: "Dark" },
					{ value: "light", label: "Light" },
					{ value: "system", label: "System", title: "Follows your computer" },
				]}
				onChange={theme.setView}
			/>
			<Preference
				label="Gallery"
				value={gallery.view}
				options={[
					{ value: "cards", label: "Cards" },
					{ value: "filmstrip", label: "Filmstrip" },
				]}
				onChange={gallery.setView}
			/>
			<Preference
				label="Messages"
				value={messages.view}
				options={[
					{ value: "compact", label: "Compact" },
					{ value: "expanded", label: "Expanded", title: "The list and the chat side by side" },
				]}
				onChange={messages.setView}
			/>
			<Preference
				label="Smooth edges"
				value={smoothEdges.view}
				options={[
					{ value: "off", label: "Off", title: "The scan ends in the scanner's own blocks" },
					{ value: "on", label: "On", title: "Rounds off the blocky edge of the scan" },
				]}
				onChange={smoothEdges.setView}
			/>
		</section>
	);
}

export default UserPanel;
