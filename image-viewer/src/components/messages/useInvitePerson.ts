import { useState } from "react";
import { useCollectionContext } from "../../context/CollectionContext";
import { useEmitEvent } from "../../context/EventContext";
import { useImageViewerContext } from "../../context/ImageViewerContext";
import { useMessagingContext } from "../../context/MessagingContext";
import { newId } from "../../newId";
import { useSentThings } from "./useSentThings";

// Inviting someone to the session you host, from the Users tab or Messages.
function useInvitePerson() {
	const { session } = useCollectionContext();
	const { source } = useImageViewerContext();
	const { messageUser, send } = useMessagingContext();
	const { inviteFor } = useSentThings();
	const emit = useEmitEvent();
	const [sending, setSending] = useState<string | null>(null);

	const live = session && !session.ended ? session : null;
	const me = {
		slideId: source.slideId,
		sessionId: live?.collectionId ?? null,
		hosting: live?.myRole === "owner",
	};

	// Opens your conversation with them and sends it there. Not through the box
	// you write in, so nothing half written goes with it. Answers whether it went.
	const invite = async (userId: string): Promise<boolean> => {
		setSending(userId);
		messageUser(userId);
		try {
			await send({ kind: "direct", userId }, { id: newId(), body: "", attachment: await inviteFor() });
			emit("user:invited", { userId });
			return true;
		} catch {
			emit("user:invite-error", { userId });
			return false;
		} finally {
			setSending(null);
		}
	};

	return { me, invite, sending };
}

export { useInvitePerson };
