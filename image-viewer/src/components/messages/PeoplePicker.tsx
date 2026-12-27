import { useState } from "react";
import { useMessagingContext } from "../../context/MessagingContext";
import { usePresenceContext } from "../../context/PresenceContext";
import Icon from "../../icons/Icon";
import peopleSvg from "../../icons/people.svg?raw";
import { initials } from "../collections/history/history";
import type { MenuItem } from "../panel/menuItems";
import { RightClickRow } from "../panel/RightClickMenu";

interface PeoplePickerProps {
	// What's being sent, when that's why you're here.
	sending?: string;
	// Only while you're in a session.
	sessionName?: string | null;
	onSession?: () => void;
	onPicked?: () => void;
	// Left out while sending something, as a click there is the answer.
	itemsFor?: (userId: string) => MenuItem[];
	onCancel: () => void;
}

// Starting a conversation with anyone with an account - offline or not, since
// it's saved until they're back.
function PeoplePicker({ sending, sessionName, onSession, onPicked, itemsFor, onCancel }: PeoplePickerProps) {
	const { messageUser } = useMessagingContext();
	const { users } = usePresenceContext();
	const [search, setSearch] = useState("");
	const wanted = search.trim().toLowerCase();
	const people = users.filter((person) => (person.displayName || person.userId).toLowerCase().includes(wanted));

	return (
		<div className="ms-chat">
			<header className="ms-chat-top">
				<h3 className="ms-chat-title" title={sending}>
					{sending ? `Send ${sending} to` : "New message"}
				</h3>
				<button type="button" className="pn-btn ms-small" onClick={onCancel}>
					Cancel
				</button>
			</header>
			<div className="ms-picker-search">
				<input
					className="pn-field ms-search"
					type="search"
					placeholder="Find someone"
					aria-label="Find someone to message"
					autoFocus
					value={search}
					onChange={(e) => setSearch(e.target.value)}
				/>
			</div>
			<div className="ms-picker themed-scroll">
				{users.length === 0 && <p className="pn-empty">Can't load people right now.</p>}
				{users.length > 0 && people.length === 0 && <p className="pn-empty">Nobody by that name.</p>}
				{sending && sessionName && (
					<button type="button" className="pn-row ms-row" onClick={onSession}>
						<span className="ms-avatar ms-avatar-session">
							<Icon svg={peopleSvg} size={14} />
						</span>
						<span className="ms-row-name">Session chat - {sessionName}</span>
					</button>
				)}
				{people.map((person) => {
					const name = person.displayName || person.userId;
					return (
						<RightClickRow key={person.userId} label={`Options for ${name}`} items={itemsFor?.(person.userId)} className="ms-row-menu">
							<button
								type="button"
								className="pn-row ms-row"
								onClick={() => {
									onPicked?.();
									messageUser(person.userId);
								}}
							>
								<span className="ms-avatar">
									{initials(name)}
									<span className={`ms-dot${person.online ? " ms-dot-on" : ""}`} />
								</span>
								<span className="ms-row-name">{name}</span>
								<span className="pn-meta">{person.online ? "Online" : "Offline"}</span>
							</button>
						</RightClickRow>
					);
				})}
			</div>
		</div>
	);
}

export default PeoplePicker;
