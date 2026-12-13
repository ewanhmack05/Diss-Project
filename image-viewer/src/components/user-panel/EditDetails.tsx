import { useState, type FormEvent } from "react";
import { useAuthContext } from "../../context/AuthContext";
import { saveName } from "./account";

// Your name, saved to your Keycloak account. Keycloak builds the name everyone
// sees from first and last name, and wants both. Shapes and messages you've
// already saved keep the name they were saved with.
function EditDetails({ onDone }: { onDone: () => void }) {
	const { user, accountUrl, getAccessToken, refreshUser } = useAuthContext();
	const [firstName, setFirstName] = useState(user.firstName ?? "");
	const [lastName, setLastName] = useState(user.lastName ?? "");
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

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
		<form className="user-panel-section" aria-labelledby="user-panel-edit-heading" onSubmit={save}>
			<h3 id="user-panel-edit-heading" className="user-panel-name">
				Edit details
			</h3>
			<label className="user-panel-field">
				First name
				<input value={firstName} onChange={(e) => setFirstName(e.target.value)} maxLength={255} required autoComplete="given-name" autoFocus />
			</label>
			<label className="user-panel-field">
				Last name
				<input value={lastName} onChange={(e) => setLastName(e.target.value)} maxLength={255} required autoComplete="family-name" />
			</label>
			{error && (
				<p className="user-panel-error" role="alert">
					{error}
				</p>
			)}
			<div className="user-panel-buttons">
				<button type="submit" className="user-panel-button" disabled={saving}>
					{saving ? "Saving…" : "Save"}
				</button>
				<button type="button" className="user-panel-button" onClick={onDone} disabled={saving}>
					Cancel
				</button>
			</div>
		</form>
	);
}

export default EditDetails;
