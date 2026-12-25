import { useRef } from "react";
import type { CollectionRole } from "../../context/CollectionContext";
import { useRightClickMenu } from "../panel/RightClickMenu";
import type { MenuItem } from "../panel/menuItems";
import { useCopyText } from "../panel/useCopyText";
import { inviteItems, inviteSettingsItems } from "./realtimeMenus";
import { HOURS, useCopy, type SessionInviteState } from "./useSessionInvite";
import { formatLongDate } from "../saved/savedDates";
import { sessionSize } from "./sessionSize";

const CAN_TEXT: Record<CollectionRole, string> = {
	editor: "Can edit",
	viewer: "View only",
	owner: "",
};

function linkFor(code: string): string {
	return `${window.location.origin}${window.location.pathname}?invite=${encodeURIComponent(code)}`;
}

// The link's menu, but not on what's beside it to press or pick from.
function useLinkMenu(items: MenuItem[]) {
	return useRightClickMenu("Options for the invite link", (target) => (target.closest("button, label") ? [] : items));
}

// The link and code to copy, and making one. Compact, the code, the line
// about it and remaking it are in the header menu instead.
function InviteLink({ inv, compact, onChange }: { inv: SessionInviteState; compact: boolean; onChange: () => void }) {
	const { invite, busy, make } = inv;
	const copy = useCopy();
	const inputRef = useRef<HTMLInputElement>(null);
	const codeRef = useRef<HTMLInputElement>(null);
	const { onContextMenu, popup } = useLinkMenu(inviteItems(inv));

	return (
		<section className="pn-sec">
			<h3 className="pn-sec-h">Invite</h3>
			{popup}
			{invite ? (
				<div className="rt-stack" onContextMenu={onContextMenu}>
					<div className="rt-line">
						<input
							ref={inputRef}
							className="pn-field rt-grow"
							type="text"
							readOnly
							data-own-menu
							aria-label="Invite link"
							value={linkFor(invite.code)}
							onFocus={(e) => e.target.select()}
						/>
						<button
							type="button"
							className="pn-btn pn-btn-primary"
							onClick={() => copy(linkFor(invite.code), inputRef.current, "session:link-copied")}
						>
							Copy
						</button>
					</div>
					{!compact && (
						<>
							<div className="rt-line">
								<span className="pn-meta">Or the code</span>
								<input
									ref={codeRef}
									type="text"
									readOnly
									data-own-menu
									aria-label="Invite code"
									className="pn-field rt-grow rt-code"
									value={invite.code}
									onFocus={(e) => e.target.select()}
								/>
								<button type="button" className="pn-btn" onClick={() => copy(invite.code, codeRef.current, "session:code-copied")}>
									Copy
								</button>
							</div>
							<div className="rt-line">
								<span
									className="pn-meta rt-grow rt-clip"
									title={`People who join ${invite.role === "viewer" ? "can only view" : "can edit"} · until ${formatLongDate(invite.expires)}`}
								>
									{CAN_TEXT[invite.role]} · until {formatLongDate(invite.expires)}
								</span>
								<button type="button" className="pn-btn rt-small" onClick={onChange}>
									Change
								</button>
							</div>
						</>
					)}
				</div>
			) : (
				<p className="pn-note">No working link.</p>
			)}
			{!(invite && compact) && (
				<button type="button" className={`pn-btn rt-wide${invite ? "" : " pn-btn-primary"}`} disabled={busy} onClick={make}>
					{invite ? "Make a new link" : "Make a link"}
				</button>
			)}
		</section>
	);
}

// Who the link lets in as and how long it lasts - both change the working
// link straight away. Stopping it is in the header menu.
function InviteSettings({ inv }: { inv: SessionInviteState }) {
	const { session, invite, role, hours, busy, change } = inv;
	const copyText = useCopyText();
	const { onContextMenu, popup } = useLinkMenu(invite ? inviteSettingsItems(inv, linkFor(invite.code), invite.code, copyText) : []);

	return (
		<section className="pn-sec">
			<h3 className="pn-sec-h">Invite link</h3>
			{popup}
			<div className="rt-stack" onContextMenu={onContextMenu}>
				<span className="pn-meta">People who join can</span>
				<div className="pn-seg" role="group" aria-label="People who join can">
					{(["editor", "viewer"] as const).map((option) => (
						<button key={option} type="button" aria-pressed={role === option} disabled={busy} onClick={() => change(option, hours)}>
							{option === "editor" ? "Edit" : "View only"}
						</button>
					))}
				</div>
				<label className="rt-line">
					<span className="rt-grow">Link expires</span>
					<select className="pn-field" value={hours} disabled={busy} onChange={(e) => change(role, Number(e.target.value))}>
						{HOURS.map((option) => (
							<option key={option.hours} value={option.hours}>
								{option.label}
							</option>
						))}
					</select>
				</label>
				{role === "editor" && session && sessionSize(session.members, session.maxEditors).full && (
					<p className="pn-note">Editors full - new joiners view only.</p>
				)}
				<p className="pn-note">{invite ? `Until ${formatLongDate(invite.expires)}` : "For the next link you make."}</p>
			</div>
		</section>
	);
}

export { InviteLink, InviteSettings };
