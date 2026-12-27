import { useAuthContext } from "../../context/AuthContext";
import { useImageViewerContext } from "../../context/ImageViewerContext";
import { useMessagingContext } from "../../context/MessagingContext";
import { usePresenceContext } from "../../context/PresenceContext";
import { useToastContext } from "../../context/ToastContext";
import { linkToSlide } from "../gallery/slideUrl";
import type { MenuItem } from "../panel/menuItems";
import { useCopyText } from "../panel/useCopyText";
import { linkFor } from "../realtime/useSessionInvite";
import { staged } from "./attachable";
import { attachmentItems, messageItems, type WriterMenu } from "./messageMenus";
import type { Attachment, Message } from "./messages";
import { useSentThings } from "./useSentThings";

// The menus of the messages in a chat, and of what's sent in them.
function useMessageMenus(inSession: boolean) {
	const { user } = useAuthContext();
	const { source, startSlideId } = useImageViewerContext();
	const { messageUser, sendToSomeone } = useMessagingContext();
	const { deactivated } = usePresenceContext();
	const { addToast } = useToastContext();
	const { shownFor, tagFor } = useSentThings();
	const copy = useCopyText();

	const writer = (name: string): WriterMenu => ({
		me: user.id,
		inSession,
		deactivated,
		name,
		onMessage: messageUser,
	});

	// Asks who to, the same as Send where things are saved.
	const sendOn = async (message: Message, { kind, name, slideId }: Attachment) => {
		try {
			if (kind === "slideTag") {
				sendToSomeone(staged.tag(await tagFor(message)));
				return;
			}
			const shown = await shownFor(message);
			if (!shown) throw new Error("There's nothing in that to send");
			sendToSomeone({ label: name, area: shown.viewport, slideId: slideId ?? source.slideId });
		} catch (error) {
			addToast((error instanceof Error && error.message) || "Couldn't send that", "error");
		}
	};

	// name and text are as they're shown, with the word filter on.
	const messageMenu = (message: Message, name: string, text: string): MenuItem[] => messageItems(message, text, writer(name), copy);

	const attachmentMenu = (message: Message, name: string, attachment: Attachment): MenuItem[] =>
		attachmentItems(message, attachment, writer(name), {
			slideId: source.slideId,
			linkToSlide: (slideId) => linkToSlide(slideId, startSlideId),
			linkToInvite: linkFor,
			onSend: () => void sendOn(message, attachment),
			copy,
		});

	return { messageMenu, attachmentMenu };
}

export { useMessageMenus };
