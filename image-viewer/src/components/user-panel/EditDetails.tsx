import { useState, type FormEvent } from "react";
import { useAuthContext } from "../../context/AuthContext";
import { useRightClickMenu } from "../panel/RightClickMenu";
import { useCopyText } from "../panel/useCopyText";
import { saveName } from "./account";
import { problemItems } from "./accountMenus";

// Your name, saved to your Keycloak account. Keycloak builds the name everyone
// sees from first and last name, and wants both. Shapes and messages you've
// already saved keep the name they were saved with.
function EditDetails({ onDone }: { onDone: () => void }) {
	const { user, accountUrl, getAccessToken, refreshUser } = useAuthContext();
	const [firstName, setFirstName] = useState(user.firstName ?? "");
	const [lastName, setLastName] = useState(user.lastName ?? "");
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const errorMenu = useRightClickMenu("Options for this message", problemItems(error, useCopyText()));

	const unchanged = firstName.trim() === (user.firstName ?? "") && lastName.trim() === (user.lastName ?? "");

	const save = async (e: FormEvent) => {
		e.preventDefault();
		if (unchanged) return onDone();
		setSaving(true);
		setError(null);
		const problem = await saveName(accountUrl, getAccessToken(), firstName, lastName);
		if (problem) {
			setError(problem);
			setSaving(false);
			return;
		}
		// Saved either way - if the refresh fails the new name shows at the next sign in.
		await refreshUser().catch(() => {});
		onDone();
	};

	return (
		<form className="user-panel" aria-labelledby="user-panel-edit-heading" onSubmit={save}>
			<div className="user-panel-body">
				<section className="pn-sec">
					<h3 id="user-panel-edit-heading" className="pn-sec-h">
						Edit details
					</h3>
					<label className="user-panel-field">
						First name
						<input
							className="pn-field"
							value={firstName}
							onChange={(e) => setFirstName(e.target.value)}
							maxLength={255}
							required
							autoComplete="given-name"
							autoFocus
						/>
					</label>
					<label className="user-panel-field">
						Last name
						<input
							className="pn-field"
							value={lastName}
							onChange={(e) => setLastName(e.target.value)}
							maxLength={255}
							required
							autoComplete="family-name"
						/>
					</label>
					{error && (
						<p className="pn-note user-panel-error" role="alert" onContextMenu={errorMenu.onContextMenu}>
							{error}
						</p>
					)}
					{errorMenu.popup}
				</section>
			</div>
			<div className="pn-foot">
				<button type="submit" className="pn-btn pn-btn-primary user-panel-grow" disabled={saving}>
					{saving ? "Saving…" : "Save"}
				</button>
				<button type="button" className="pn-btn" onClick={onDone} disabled={saving}>
					Cancel
				</button>
			</div>
		</form>
	);
}

export default EditDetails;
