import type { ReactNode } from "react";
import { useAuthContext } from "../../context/AuthContext";
import { useCollectionContext } from "../../context/CollectionContext";
import { useMessagingContext } from "../../context/MessagingContext";
import { useNavigationContext } from "../../context/NavigationContext";
import { useRealtimeContext } from "../../context/RealtimeContext";
import { useViewportsContext } from "../../context/ViewportsContext";
import { useRightClickMenu } from "../panel/RightClickMenu";
import { viewportShown } from "../realtime/realtime";
import { sessionSize } from "../realtime/sessionSize";
import { personMenuItems } from "./personMenu";

interface PersonProps {
	as?: "li" | "span";
	// Left out when it isn't known, for no menu.
	userId: string | undefined;
	name: string;
	className?: string;
	title?: string;
	children: ReactNode;
}

// Someone's name, with a right-click to message them or to hide or show where
// they're looking, like their chip on the map. Your own has no menu.
function Person({ as: Tag = "li", userId, name, className, title, children }: PersonProps) {
	const { user } = useAuthContext();
	const { others } = useRealtimeContext();
	const { status: messaging, messageUser } = useMessagingContext();
	const { shown, setShown } = useViewportsContext();
	const { viewportsHidden } = useNavigationContext();
	const { session } = useCollectionContext();

	const itemsFor = (id: string) => {
		const large = session ? sessionSize(session.members, session.maxEditors).large : false;
		const on = viewportShown(id, shown, large);
		return personMenuItems({
			onMessage: messaging === "off" ? null : () => messageUser(id),
			box: others.some((p) => p.userId === id) ? { on, hiddenForAll: viewportsHidden, onToggle: () => setShown(id, !on) } : null,
		});
	};
	const { onContextMenu, popup } = useRightClickMenu(`Options for ${name}`, userId && userId !== user.id ? () => itemsFor(userId) : undefined);

	return (
		<Tag className={className} title={title} onContextMenu={onContextMenu}>
			{children}
			{popup}
		</Tag>
	);
}

export default Person;
