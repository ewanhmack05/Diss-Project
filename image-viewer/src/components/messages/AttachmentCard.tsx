import { useEffect, useRef, useState } from "react";
import { useImageViewerContext } from "../../context/ImageViewerContext";
import { useMessagingContext } from "../../context/MessagingContext";
import { useToastContext } from "../../context/ToastContext";
import { formatShortDate } from "../saved/savedDates";
import AreaPreview from "./AreaPreview";
import type { ShownArea } from "./sentArea";
import type { MenuItem } from "../panel/menuItems";
import { useRightClickMenu } from "../panel/RightClickMenu";
import { useInviteGate } from "../realtime/InviteGate";
import { attachmentMenuLabel } from "./messageMenus";
import { attachmentNoun, formatBytes, type Attachment, type Message } from "./messages";
import { useSentThings } from "./useSentThings";
import { censorText } from "../../textFilter";

// Over this it takes asking, rather than downloading megabytes for a thumbnail
// on just scrolling past.
const PREVIEW_WITHOUT_ASKING_BYTES = 1024 * 1024;

interface AttachmentCardProps {
	message: Message;
	attachment: Attachment;
	// You sent it, so it's yours already - adding it would only be a duplicate.
	mine: boolean;
	items: MenuItem[];
	onChanged: (attachment: Attachment) => void;
	// Its preview's arrived, so it's taller than it was.
	onGrew: () => void;
}

// Something sent in a message: what it is, and adding it to your own collection
// as a copy. An invite opens the same preview as a link, which already says if
// it's stopped, run out or for another slide. A tag opens in the gallery,
// narrowed to it.
function AttachmentCard({ message, attachment, mine, items, onChanged, onGrew }: AttachmentCardProps) {
	const { addToMine, shownFor, tagFor, viewOnMap } = useSentThings();
	const { shownArea, showArea, openSlideTag } = useMessagingContext();
	const { openInvite } = useInviteGate();
	const { source, moveToSlide } = useImageViewerContext();
	const { addToast } = useToastContext();
	const [adding, setAdding] = useState(false);
	const [viewing, setViewing] = useState(false);
	const [preview, setPreview] = useState<ShownArea | null>(null);
	const [previewAsked, setPreviewAsked] = useState(false);
	const { onContextMenu, popup } = useRightClickMenu(attachmentMenuLabel(attachment), items);
	const cardRef = useRef<HTMLDivElement>(null);
	const name = censorText(attachment.name);

	const [opening, setOpening] = useState(false);
	const previewable = attachment.kind !== "invite" && attachment.kind !== "slideTag";
	const big = attachment.bytes > PREVIEW_WITHOUT_ASKING_BYTES;
	const wanted = previewable && (!big || previewAsked);

	// Only once it's scrolled into sight, since each one is a download.
	useEffect(() => {
		const card = cardRef.current;
		if (!wanted || !card) return;
		let stopped = false;
		const observer = new IntersectionObserver((entries) => {
			if (!entries.some((entry) => entry.isIntersecting)) return;
			observer.disconnect();
			shownFor(message)
				.then((shown) => {
					if (!stopped) setPreview(shown);
				})
				.catch(() => {});
		});
		observer.observe(card);
		return () => {
			stopped = true;
			observer.disconnect();
		};
	}, [wanted, shownFor, message]);

	const elsewhere = !!attachment.slideId && attachment.slideId !== source.slideId;
	const add = () => {
		setAdding(true);
		addToMine(message)
			.then((updated) => {
				onChanged(updated);
				addToast(elsewhere ? `Added to your collection for slide ${attachment.slideId}` : "Added to your collection", "success");
			})
			.catch((error: Error) => addToast(error.message || "Couldn't add that - nothing was added", "error"))
			.finally(() => setAdding(false));
	};

	useEffect(() => {
		if (preview) onGrew();
	}, [preview, onGrew]);

	const showing = shownArea?.messageId === message.id;
	const view = () => {
		if (showing) {
			showArea(null);
			return;
		}
		setViewing(true);
		viewOnMap(message)
			.catch((error: Error) => addToast(error.message || "Couldn't show that", "error"))
			.finally(() => setViewing(false));
	};

	const openInGallery = () => {
		setOpening(true);
		tagFor(message)
			.then(openSlideTag)
			.catch((error: Error) => addToast(error.message || "Couldn't open that", "error"))
			.finally(() => setOpening(false));
	};

	const meta =
		attachment.kind === "slideTag" || attachment.kind === "invite"
			? []
			: [
					attachment.kind !== "area" && formatBytes(attachment.bytes),
					elsewhere && `From slide ${attachment.slideId}`,
					attachment.lastAddedByMe && `Added ${formatShortDate(attachment.lastAddedByMe)}`,
				].filter(Boolean);

	return (
		<div ref={cardRef} className="ms-card" onContextMenu={onContextMenu}>
			{popup}
			{preview && (
				<AreaPreview
					area={preview}
					slideId={attachment.slideId ?? source.slideId}
					label={`Preview of ${name}`}
					onOpen={elsewhere || showing ? undefined : view}
				/>
			)}
			<span className="ms-card-kind">{attachmentNoun(attachment.kind)}</span>
			<span className="ms-card-name" title={name}>
				{name}
			</span>
			{meta.length > 0 && <span className="pn-meta ms-card-meta">{meta.join(" · ")}</span>}
			{attachment.kind === "slideTag" ? (
				<span className="ms-card-actions">
					<button type="button" className="pn-btn ms-small ms-accent" disabled={opening} onClick={openInGallery}>
						{opening ? "Opening…" : "Open in gallery"}
					</button>
				</span>
			) : attachment.kind === "invite" ? (
				attachment.inviteCode &&
				!mine && (
					<span className="ms-card-actions">
						<button type="button" className="pn-btn ms-small ms-accent" onClick={() => openInvite(attachment.inviteCode!)}>
							Have a look
						</button>
					</span>
				)
			) : (
				<span className="ms-card-actions">
					{previewable && big && !previewAsked && (
						<button type="button" className="pn-btn ms-small" onClick={() => setPreviewAsked(true)}>
							Preview
						</button>
					)}
					{elsewhere && (
						<button type="button" className="pn-btn ms-small" onClick={() => void moveToSlide(attachment.slideId!)}>
							Open slide {attachment.slideId}
						</button>
					)}
					{!elsewhere && (
						<button
							type="button"
							className={`pn-btn ms-small${showing ? " ms-accent" : ""}`}
							disabled={viewing}
							aria-pressed={showing}
							onClick={view}
						>
							{viewing ? "Finding…" : showing ? "Stop showing" : "View"}
						</button>
					)}
					{!mine && attachment.kind !== "area" && (
						<button type="button" className="pn-btn ms-small ms-accent" disabled={adding} onClick={add}>
							{adding ? "Adding…" : attachment.lastAddedByMe ? "Add again" : "Add to my collection"}
						</button>
					)}
				</span>
			)}
		</div>
	);
}

export default AttachmentCard;
