import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAuthContext } from "../../context/AuthContext";
import { useMessagingContext } from "../../context/MessagingContext";
import { useToastContext } from "../../context/ToastContext";
import Icon from "../../icons/Icon";
import closeSvg from "../../icons/close.svg?raw";
import paperclipSvg from "../../icons/paperclip.svg?raw";
import peopleSvg from "../../icons/people.svg?raw";
import sendSvg from "../../icons/send.svg?raw";
import { newId } from "../../newId";
import { censorText } from "../../textFilter";
import { initials } from "../collections/history/history";
import type { MenuItem } from "../panel/menuItems";
import MoreMenu from "../panel/MoreMenu";
import { RightClickRow, useRightClickMenu } from "../panel/RightClickMenu";
import { dayHeading, formatTime } from "../saved/savedDates";
import AttachmentCard from "./AttachmentCard";
import SendMenu from "./SendMenu";
import { messageBoxHeight } from "./messageBox";
import { attachmentMenuLabel } from "./messageMenus";
import {
	BODY_COUNT_FROM,
	MAX_BODY,
	draftToSend,
	mergeMessages,
	slideTagAttachment,
	startsRun,
	type Attachment,
	type ChatTarget,
	type Conversation,
	type Draft,
	type Message,
	type Staged,
} from "./messages";
import { useMessageMenus } from "./useMessageMenus";
import { useSentThings } from "./useSentThings";

const PAGE = 50;

interface ConversationViewProps {
	target: ChatTarget;
	// Null until the first message, for someone you've not written to.
	conversation: Conversation | null;
	title: string;
	// Why you can't write, when you can't - an ended session.
	readOnlyNote?: string;
	// For its more button and a right-click on its top.
	options: MenuItem[];
	drafts: Map<string, Draft>;
}

// One conversation: its messages, oldest at the top, and the box to write in.
function ConversationView({ target, conversation, title, readOnlyNote, options, drafts }: ConversationViewProps) {
	const { user } = useAuthContext();
	const { loadMessages, send, markRead, lastWaiting, pendingSend, takePendingSend } = useMessagingContext();
	const { attachmentFor, inviteFor, areaFor } = useSentThings();
	const { addToast } = useToastContext();
	const { messageMenu, attachmentMenu } = useMessageMenus(target.kind === "session");
	const top = useRightClickMenu("Conversation options", options);
	const draftKey = target.kind === "session" ? target.sessionId : target.userId;
	const [draft] = useState(() => drafts.get(draftKey));
	const [messages, setMessages] = useState<Message[]>([]);
	const [total, setTotal] = useState(0);
	const [problem, setProblem] = useState<string | null>(null);
	const [loaded, setLoaded] = useState(false);
	const [body, setBody] = useState(draft?.body ?? "");
	const [staged, setStaged] = useState<Staged | null>(draft?.staged ?? null);
	const [sending, setSending] = useState(false);
	const [menuOpen, setMenuOpen] = useState(false);
	const scrollRef = useRef<HTMLDivElement>(null);
	const boxRef = useRef<HTMLTextAreaElement>(null);
	const draftId = useRef(draft?.id ?? newId());
	const tried = useRef(draft?.tried);
	// The newest message that's been loaded, and so shown.
	const [shownTo, setShownTo] = useState<string | null>(null);
	// Reading further back shouldn't jump to the bottom, and nor should something
	// arriving when you've scrolled up.
	const stickToBottom = useRef(true);

	const conversationId = conversation?.id ?? null;

	// Something sent from where it's saved, once it's been said who to. Only ever
	// here once that's settled - see MessagesPanel.
	useEffect(() => {
		if (pendingSend) setStaged(takePendingSend());
	}, [pendingSend, takePendingSend]);

	const keepDraft = useCallback(() => {
		if (body || staged) drafts.set(draftKey, { id: draftId.current, body, staged, tried: tried.current });
		else drafts.delete(draftKey);
	}, [drafts, draftKey, body, staged]);

	useEffect(keepDraft, [keepDraft]);

	const loadNewest = useCallback(() => {
		if (!conversationId) return;
		loadMessages(conversationId, 0, PAGE)
			.then((page) => {
				setMessages((current) => mergeMessages(current, page.messages));
				setTotal(page.total);
				setShownTo(mergeMessages([], page.messages).at(-1)?.id ?? null);
				setProblem(null);
				setLoaded(true);
			})
			.catch((error: Error) => setProblem(error.message));
	}, [conversationId, loadMessages]);

	useEffect(loadNewest, [loadNewest]);

	// Fetched rather than taken from the hub, which only says something's there.
	useEffect(() => {
		if (lastWaiting && lastWaiting.conversationId === conversationId) loadNewest();
	}, [lastWaiting, conversationId, loadNewest]);

	// Being open is reading it, but only what's been shown. One that came while the
	// hub was away is only heard of as another unread, so that's fetched first.
	// The answer brings unread back to 0, so this settles.
	const unread = conversation?.unread ?? 0;
	useEffect(() => {
		if (unread > 0) loadNewest();
	}, [unread, loadNewest]);
	useEffect(() => {
		if (conversationId && unread > 0 && shownTo) markRead(conversationId, shownTo).catch(() => {});
	}, [conversationId, unread, shownTo, markRead]);

	const keepToBottom = useCallback(() => {
		const scroller = scrollRef.current;
		if (scroller && stickToBottom.current) scroller.scrollTop = scroller.scrollHeight;
	}, []);

	useLayoutEffect(keepToBottom, [messages, keepToBottom]);

	// The box grows with what's typed. CSS does it where field-sizing is there;
	// elsewhere (Firefox) it's set from scrollHeight.
	useLayoutEffect(() => {
		const box = boxRef.current;
		if (!box || (typeof CSS !== "undefined" && CSS.supports("field-sizing", "content"))) return;
		const style = getComputedStyle(box);
		const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
		const edges = padding + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
		box.style.height = "auto";
		box.style.height = `${messageBoxHeight(box.scrollHeight - padding, parseFloat(style.lineHeight), edges)}px`;
	}, [body]);

	const older = () => {
		if (!conversationId) return;
		stickToBottom.current = false;
		const scroller = scrollRef.current;
		const fromBottom = scroller ? scroller.scrollHeight - scroller.scrollTop : 0;
		loadMessages(conversationId, messages.length, PAGE)
			.then((page) => {
				setMessages((current) => mergeMessages(current, page.messages));
				setTotal(page.total);
				// Stays on the same message once the older ones are above it.
				requestAnimationFrame(() => {
					if (scroller) scroller.scrollTop = scroller.scrollHeight - fromBottom;
				});
			})
			.catch((error: Error) => addToast(error.message, "error"));
	};

	const canSend = !sending && (body.trim().length > 0 || !!staged) && body.length <= MAX_BODY;

	const submit = async () => {
		if (!canSend) return;
		setSending(true);
		// On its way, so coming back to this chat before it's gone doesn't show it again.
		drafts.delete(draftKey);
		const sent = draftToSend({ id: draftId.current, body: body.trim(), staged, tried: tried.current });
		draftId.current = sent.id;
		tried.current = sent.tried;
		try {
			const attachment = !staged
				? undefined
				: "invite" in staged
					? await inviteFor()
					: "area" in staged
						? areaFor(staged)
						: "slideTag" in staged
							? slideTagAttachment(staged.slideTag)
							: await attachmentFor(staged.pick, sent.id, target);
			const saved = await send(target, { id: draftId.current, body: body.trim(), attachment });
			// Its id's used now, and messaging would take anything else sent with it for this again.
			if (drafts.get(draftKey)?.id === draftId.current) drafts.delete(draftKey);
			stickToBottom.current = true;
			setMessages((current) => mergeMessages(current, [saved]));
			setTotal((n) => n + 1);
			setBody("");
			setStaged(null);
			draftId.current = newId();
			tried.current = undefined;
		} catch (error) {
			// The last go did get there, and this isn't the same as it. So that's
			// shown, and sending again is another message.
			if (error instanceof Error && error.cause === 409) {
				draftId.current = newId();
				tried.current = undefined;
				loadNewest();
			}
			keepDraft();
			addToast(error instanceof Error ? error.message : "Couldn't send that", "error");
		} finally {
			setSending(false);
		}
	};

	const updateAttachment = (messageId: string, attachment: Attachment) =>
		setMessages((current) => current.map((m) => (m.id === messageId ? { ...m, attachment } : m)));

	return (
		<div className="ms-chat">
			<header className="ms-chat-top" onContextMenu={top.onContextMenu}>
				<span className={`ms-avatar${target.kind === "session" ? " ms-avatar-session" : ""}`}>
					{target.kind === "session" ? <Icon svg={peopleSvg} size={14} /> : initials(title)}
				</span>
				<h3 className="ms-chat-title" title={title}>
					{title}
				</h3>
				{options.length > 0 && <MoreMenu label="Conversation options" items={options} />}
				{top.popup}
			</header>

			<div
				ref={scrollRef}
				className="ms-scroll themed-scroll"
				onScroll={(e) => {
					const scroller = e.currentTarget;
					stickToBottom.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40;
				}}
			>
				{messages.length < total && (
					<button type="button" className="pn-btn ms-small ms-older" onClick={older}>
						Older messages
					</button>
				)}
				{problem && <p className="pn-empty">{problem}</p>}
				{!problem && messages.length === 0 && (!conversationId || loaded) && <p className="pn-empty">No messages yet.</p>}
				{messages.map((message, index) => {
					const mine = message.fromUserId === user.id;
					const before = messages[index - 1];
					const newDay = !before || dayHeading(before.sent) !== dayHeading(message.sent);
					const starts = newDay || startsRun(before, message);
					const attachment = message.attachment;
					const name = censorText(message.fromName);
					const text = censorText(message.body);
					const attachmentOptions = attachment ? attachmentMenu(message, name, attachment) : [];
					// On its own, what's sent has its menu on the name and time too.
					const messageOptions = message.body ? messageMenu(message, name, text) : attachmentOptions;
					const messageLabel = attachment && !message.body ? attachmentMenuLabel(attachment) : "Options for this message";
					return (
						<div key={message.id} className="ms-message-wrap">
							{newDay && <p className="pn-meta ms-day">{dayHeading(message.sent)}</p>}
							<div className={`ms-message${mine ? " ms-message-mine" : ""}${starts ? " ms-message-starts" : ""}`}>
								{starts && (
									<RightClickRow label={messageLabel} items={messageOptions} className="pn-meta ms-from">
										<b>{mine ? "You" : name}</b> <time dateTime={message.sent}>{formatTime(message.sent)}</time>
									</RightClickRow>
								)}
								{message.body && (
									<RightClickRow label={messageLabel} items={messageOptions} className="ms-bubble">
										{text}
									</RightClickRow>
								)}
								{attachment && (
									<AttachmentCard
										message={message}
										attachment={attachment}
										mine={mine}
										items={attachmentOptions}
										onChanged={(a) => updateAttachment(message.id, a)}
										onGrew={keepToBottom}
									/>
								)}
							</div>
						</div>
					);
				})}
			</div>

			{readOnlyNote ? (
				<p className="pn-foot pn-note">{readOnlyNote}</p>
			) : (
				<div className="pn-foot ms-write">
					{menuOpen && <SendMenu offerInvite={target.kind === "direct"} onPick={setStaged} onClose={() => setMenuOpen(false)} />}
					{staged && (
						<span className="ms-staged">
							<span className="ms-staged-label" title={censorText(staged.label)}>
								{censorText(staged.label)}
							</span>
							<button type="button" className="ms-unstage" aria-label="Don't send this" onClick={() => setStaged(null)}>
								<Icon svg={closeSvg} size={12} />
							</button>
						</span>
					)}
					{body.length >= BODY_COUNT_FROM && (
						<span className={`pn-num ms-count${body.length > MAX_BODY ? " ms-count-over" : ""}`}>
							{body.length.toLocaleString("en-GB")} / {MAX_BODY.toLocaleString("en-GB")}
						</span>
					)}
					<div className="ms-write-row">
						<button
							type="button"
							className={`pn-ib${menuOpen ? " on" : ""}`}
							title="Attach"
							aria-label="Attach an area or an invite"
							aria-expanded={menuOpen}
							onClick={() => setMenuOpen((open) => !open)}
						>
							<Icon svg={paperclipSvg} size={16} />
						</button>
						<textarea
							ref={boxRef}
							className="pn-field ms-input"
							rows={1}
							aria-label="Write a message"
							placeholder="Message"
							value={body}
							onChange={(e) => setBody(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
									e.preventDefault();
									submit();
								}
							}}
						/>
						<button type="button" className="pn-btn pn-btn-primary" aria-label={sending ? "Sending" : "Send"} disabled={!canSend} onClick={submit}>
							<Icon svg={sendSvg} size={16} />
							<span className="ms-send-text">Send</span>
						</button>
					</div>
				</div>
			)}
		</div>
	);
}

export default ConversationView;
