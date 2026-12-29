import { useState } from "react";
import { useCollectionContext } from "../../context/CollectionContext";
import { useDialogContext } from "../../context/DialogContext";
import { useEmitEvent } from "../../context/EventContext";
import { useImageViewerContext } from "../../context/ImageViewerContext";
import { useMessagingContext } from "../../context/MessagingContext";
import { usePresenceContext } from "../../context/PresenceContext";
import { useToastContext } from "../../context/ToastContext";
import type { MenuItem } from "../panel/menuItems";
import { useCopyText } from "../panel/useCopyText";
import { linkFor } from "../realtime/useSessionInvite";
import { personItems, readItems, sessionChatItems } from "./messageMenus";
import type { Conversation } from "./messages";
import { useInvitePerson } from "./useInvitePerson";
import { useSentThings } from "./useSentThings";

// The menus of the conversations - their rows in the list, and the top of the
// open one. Once for the panel, as inviting someone from the list can close it.
function useChatMenus() {
	const { conversations, sessionChat, markRead, deleteConversation, closeConversation } = useMessagingContext();
	const { session } = useCollectionContext();
	const { users, deactivated } = usePresenceContext();
	const { moveToSlide } = useImageViewerContext();
	const { addToast } = useToastContext();
	const { showDialog } = useDialogContext();
	const { inviteFor } = useSentThings();
	const { me, invite, sending } = useInvitePerson();
	const copyText = useCopyText();
	const emit = useEmitEvent();
	const [copying, setCopying] = useState(false);
	// Two at once with no working link would each make one, and the second stops the first.
	const busy = copying || !!sending;

	const failed = (error: Error) => addToast(error.message, "error");

	const copyInvite = () => {
		setCopying(true);
		inviteFor()
			.then(({ inviteCode }) => copyText(linkFor(inviteCode!), "the invite link"))
			.catch(() => emit("session:error"))
			.finally(() => setCopying(false));
	};

	const confirmDelete = (title: string, message: string, conversationId: string, onDeleted?: () => void) =>
		showDialog({
			title,
			message,
			actions: [
				{ label: "Delete", onClick: () => void deleteConversation(conversationId).then(onDeleted).catch(failed) },
				{ label: "Cancel" },
			],
		});

	const personMenu = (userId: string): MenuItem[] =>
		personItems(deactivated.has(userId) ? undefined : users.find((u) => u.userId === userId), {
			me,
			busy,
			onGo: (slideId) => void moveToSlide(slideId),
			onInvite: (id) => void invite(id),
		});

	// conversation is null until the first message.
	const directMenu = (userId: string, name: string, conversation: Conversation | null): MenuItem[] => {
		const label = `Delete your conversation with ${name}`;
		const message = "It goes from your list. They keep their copy, and it comes back if either of you writes.";
		return [
			...personMenu(userId),
			...(conversation
				? [{ label, danger: true, onSelect: () => confirmDelete(label, message, conversation.id, () => closeConversation(userId)) }]
				: []),
		];
	};

	const sessionMenu = (): MenuItem[] =>
		sessionChatItems({
			owner: session?.myRole === "owner",
			ended: !!session?.ended,
			busy,
			onCopyInvite: copyInvite,
			onDelete:
				sessionChat && (() => confirmDelete("Delete this session's chat", "Gone for everyone in the session. Can't be undone.", sessionChat.id)),
		});

	const readMenu = (conversation: Conversation | null): MenuItem[] =>
		readItems(conversation, [...conversations, sessionChat], (ids) => void Promise.all(ids.map((id) => markRead(id))).catch(failed));

	return { personMenu, directMenu, sessionMenu, readMenu };
}

export { useChatMenus };
