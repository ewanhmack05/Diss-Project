import type { AuthUser } from "../../context/AuthContext";
import type { MenuItem } from "../panel/menuItems";

type Copy = (text: string, what: string) => void;

// Your picture, name, username and email. A guest only has the name they typed.
function detailsItems(user: AuthUser, onMakeAccount: () => void, copy: Copy): MenuItem[] {
	if (user.guest) return [{ label: "Make an account", onSelect: onMakeAccount }];
	const { name, username, email } = user;
	return [
		{ label: "Copy name", onSelect: () => copy(name, "your name") },
		{ label: "Copy username", onSelect: () => copy(username, "your username") },
		...(email ? [{ label: "Copy email", onSelect: () => copy(email, "your email") }] : []),
	];
}

// What went wrong, as some say to ask an admin.
const problemItems = (problem: string | null, copy: Copy): MenuItem[] =>
	problem ? [{ label: "Copy message", onSelect: () => copy(problem, "the message") }] : [];

export { detailsItems, problemItems };
