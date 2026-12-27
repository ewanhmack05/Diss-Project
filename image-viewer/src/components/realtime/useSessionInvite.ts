import { useEffect, useState } from "react";
import { useCollectionContext, type CollectionRole, type Invite } from "../../context/CollectionContext";
import { useEmitEvent } from "../../context/EventContext";

const HOURS = [
	{ hours: 1, label: "in 1 hour" },
	{ hours: 24, label: "in 24 hours" },
	{ hours: 24 * 7, label: "in 7 days" },
];

// The option closest to how long the link was made to last.
function hoursOf(invite: Invite): number {
	const made = (new Date(invite.expires).getTime() - new Date(invite.created).getTime()) / 3_600_000;
	return HOURS.reduce((best, option) => (Math.abs(option.hours - made) < Math.abs(best - made) ? option.hours : best), HOURS[0].hours);
}

function linkFor(code: string): string {
	return `${window.location.origin}${window.location.pathname}?invite=${encodeURIComponent(code)}`;
}

// The session's one working link, who it lets in as and how long it lasts.
// One per panel, shared by the link, Settings and the header menu. Only
// loaded for the host.
function useSessionInvite(enabled: boolean) {
	const { session, loadInvites, inviteChanges, createInvite, updateInvite, stopInvite } = useCollectionContext();
	const emit = useEmitEvent();
	const [invite, setInvite] = useState<Invite | null>(null);
	const [role, setRole] = useState<CollectionRole>("editor");
	const [hours, setHours] = useState(24);
	const [busy, setBusy] = useState(false);
	const sessionId = session?.collectionId;

	// Only a different session clears it - a new invite made elsewhere just
	// replaces it once it's loaded.
	useEffect(() => {
		setInvite(null);
	}, [sessionId]);

	useEffect(() => {
		let cancelled = false;
		if (!sessionId || !enabled) return;
		loadInvites()
			.then((invites) => {
				if (cancelled) return;
				const current = invites[0] ?? null;
				setInvite(current);
				if (current) {
					setRole(current.role);
					setHours(hoursOf(current));
				}
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, [sessionId, enabled, loadInvites, inviteChanges]);

	// A new one stops the old one, for when the old one has gone further than
	// it should. Same role and expiry as before.
	const make = () => {
		setBusy(true);
		createInvite(role, hours)
			.then(setInvite)
			.catch(() => emit("session:error"))
			.finally(() => setBusy(false));
	};

	// With a working link, changing either setting changes it straight away.
	const change = (nextRole: CollectionRole, nextHours: number) => {
		const before = { role, hours };
		setRole(nextRole);
		setHours(nextHours);
		if (!invite) return;
		setBusy(true);
		updateInvite(invite.code, nextRole, nextHours)
			.then(setInvite)
			.catch(() => {
				setRole(before.role);
				setHours(before.hours);
				emit("session:error");
			})
			.finally(() => setBusy(false));
	};

	const stop = () => {
		if (!invite) return;
		stopInvite(invite.code)
			.then(() => setInvite(null))
			.catch(() => emit("session:error"));
	};

	return { session, invite, role, hours, busy, make, change, stop };
}

type SessionInviteState = ReturnType<typeof useSessionInvite>;

// Clipboard needs https or localhost - otherwise the field's text is
// selected so it can be copied by hand.
function useCopy() {
	const emit = useEmitEvent();
	return (text: string, field: HTMLInputElement | null, copied: string) => {
		const fallback = () => field?.select();
		if (!navigator.clipboard) {
			fallback();
			return;
		}
		navigator.clipboard
			.writeText(text)
			.then(() => emit(copied))
			.catch(fallback);
	};
}

export { HOURS, linkFor, useSessionInvite, useCopy };
export type { SessionInviteState };
