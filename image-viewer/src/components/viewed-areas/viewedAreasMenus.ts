import type { MenuItem } from "../panel/menuItems";
import { EVERYONE } from "./review";

interface ReviewMenu {
	members: readonly { userId: string; displayName: string }[];
	// The host, whose menu it is.
	myId: string;
	// Whose is showing - a user id, EVERYONE or null.
	picked: string | null;
	onPick: (who: string) => void;
}

// Whose viewed areas to show, for a session's host.
function reviewItems({ members, myId, picked, onPick }: ReviewMenu): MenuItem[] {
	const people = [
		{ who: EVERYONE, label: "Everyone" },
		...members.map(({ userId, displayName }) => ({ who: userId, label: userId === myId ? "You" : displayName || userId })),
	];
	return [
		{
			label: picked ? "Show someone else's" : "Show what someone viewed",
			items: people.filter(({ who }) => who !== picked).map(({ who, label }) => ({ label, onSelect: () => onPick(who) })),
		},
	];
}

interface OverviewMenu {
	// Whether it's on the whole slide. Null while viewed areas are showing, as
	// there's a button for it then.
	whole: boolean | null;
	onWhole: (whole: boolean) => void;
	// See reviewItems. Empty for anyone but the host.
	review: MenuItem[];
}

function overviewItems({ whole, onWhole, review }: OverviewMenu): MenuItem[] {
	return [...(whole === null ? [] : [{ label: whole ? "Follow where I am" : "Show the whole slide", onSelect: () => onWhole(!whole) }]), ...review];
}

export { overviewItems, reviewItems };
