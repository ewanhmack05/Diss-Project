import type { HTMLAttributes } from "react";
import { useRightClickMenu } from "../panel/RightClickMenu";
import { usePersonItems, type PersonPlace } from "./usePersonItems";

interface PersonProps extends HTMLAttributes<HTMLElement> {
	as?: "li" | "span";
	// Left out when it isn't known, for no menu.
	userId: string | undefined;
	name: string;
	// See usePersonItems.
	place?: PersonPlace;
	connectionId?: string;
}

// Someone's name, or the row it's in, with a right-click for what you can do
// with them. Your own has no menu.
function Person({ as: Tag = "li", userId, name, place = "name", connectionId, ...rest }: PersonProps) {
	const itemsFor = usePersonItems();
	const { onContextMenu, popup } = useRightClickMenu(`Options for ${name}`, userId ? () => itemsFor(userId, place, connectionId) : undefined);

	return (
		<>
			<Tag {...rest} onContextMenu={onContextMenu} />
			{/* Not inside it, or pointing at the menu would count as pointing at them. */}
			{popup}
		</>
	);
}

export default Person;
