import { useAuthContext } from "../../context/AuthContext";
import { useCollectionContext } from "../../context/CollectionContext";
import { useEmitEvent } from "../../context/EventContext";
import { useMessagingContext } from "../../context/MessagingContext";
import { useNavigationContext } from "../../context/NavigationContext";
import { useRealtimeContext } from "../../context/RealtimeContext";
import { useViewportsContext } from "../../context/ViewportsContext";
import type { MenuItem } from "../panel/menuItems";
import { viewportShown } from "../realtime/realtime";
import { sessionSize } from "../realtime/sessionSize";
import { useTellEveryone } from "../realtime/useTellEveryone";
import { onlyShown } from "./chips";
import { personMenuItems } from "./personMenu";

// Where the name is. panel is the Active tab, chip is over the slide, users is
// the Users tab and name is anywhere else, which leaves out the host's items.
type PersonPlace = "panel" | "chip" | "users" | "name";

// What can be done with someone, for their right-click and their more button.
// Nothing for yourself.
function usePersonItems() {
	const { user } = useAuthContext();
	const { others, navigation, askToLook, askToOpen, askToEdit } = useRealtimeContext();
	const { status: messaging, messageUser } = useMessagingContext();
	const { shown, setShown, setManyShown, pointAt } = useViewportsContext();
	const { viewportsHidden, goTo } = useNavigationContext();
	const { session, roomId, setMemberRole, removeMember } = useCollectionContext();
	const emit = useEmitEvent();
	const tellEveryone = useTellEveryone();

	const hosting = !!roomId && session?.myRole === "owner";
	const large = session ? sessionSize(session.members, session.maxEditors).large : false;
	const everyone = [...new Set(others.map((p) => p.userId))];
	const change = (action: Promise<void>) => action.then(tellEveryone).catch(() => emit("session:error"));
	const send = (ask: Promise<unknown>) => ask.then(() => emit("request:sent")).catch(() => emit("request:error"));

	// connectionId is the tab of theirs the name's for, when it's for just one.
	return (userId: string, place: PersonPlace, connectionId?: string): MenuItem[] => {
		if (userId === user.id) return [];
		const tabs = others.filter((p) => p.userId === userId);
		const connectionIds = tabs.map((p) => p.connectionId);
		const viewport = (tabs.find((p) => p.connectionId === connectionId) ?? tabs.find((p) => p.viewport))?.viewport;
		const guest = tabs.some((p) => p.guest);
		const member = session?.members.find((m) => m.userId === userId && m.role !== "owner");
		const on = viewportShown(userId, shown, large);
		const only = onlyShown(userId, everyone, shown, large);

		return personMenuItems({
			view:
				tabs.length > 0 && place !== "users"
					? {
							on,
							hiddenForAll: viewportsHidden,
							onToggle:
								place === "chip"
									? null
									: () => {
											setShown(userId, !on);
											// Pointing at a name shows a box that's off.
											pointAt(null);
										},
							only:
								everyone.length > 1
									? {
											on: only,
											onPick: () => {
												setManyShown(everyone, only);
												setShown(userId, true);
											},
										}
									: null,
							onGo: viewport ? () => goTo(viewport) : null,
						}
					: null,
			onMessage: messaging === "off" || guest || place === "users" ? null : () => messageUser(userId),
			ask:
				hosting && tabs.length > 0 && (place === "panel" || place === "chip")
					? {
							presenting: navigation === "present",
							onLook: () => send(askToLook(connectionIds)),
							onOpen: (panel) => send(askToOpen(connectionIds, panel)),
							// The Active tab has a button for it.
							onEdit: guest && place === "chip" ? () => send(Promise.all(connectionIds.map(askToEdit))) : null,
						}
					: null,
			member:
				hosting && member && place !== "name"
					? {
							name: member.displayName || userId,
							canEdit: member.role === "editor",
							onRole: (role) => change(setMemberRole(userId, role)),
							onTakeOut: (stopLink) => change(removeMember(userId, stopLink)),
						}
					: null,
		});
	};
}

export { usePersonItems };
export type { PersonPlace };
