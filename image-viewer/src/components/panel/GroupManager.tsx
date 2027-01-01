import { useState, type ReactNode } from "react";
import MoreMenu, { type MenuItem } from "./MoreMenu";
import { RightClickRow, useRightClickMenu } from "./RightClickMenu";
import { managedGroupItems } from "./menuItems";
import type { Eye } from "./GroupedList";
import Icon from "../../icons/Icon";
import { censorText } from "../../textFilter";
import chevronDownSvg from "../../icons/chevron-down.svg?raw";
import chevronRightSvg from "../../icons/chevron-right.svg?raw";
import eyeSvg from "../../icons/eye.svg?raw";
import eyeOffSvg from "../../icons/eye-off.svg?raw";
import closeSvg from "../../icons/close.svg?raw";
import "./GroupedList.css";

interface ManagedGroup {
	// null for the things in no group.
	id: string | null;
	name: string;
	colour: string | null;
	count: number;
	eye?: Eye;
	// Put what's picked in this group - "Add 3 picked" in its menu.
	onAddPicked?: () => void;
	onRename?: (name: string) => Promise<unknown>;
	// Its own page - notes, merging, everything else.
	onOpen?: () => void;
	onDelete?: () => void;
	// Anything else for its menu, before Rename.
	menu?: MenuItem[];
	// See mergeMenuItems.
	merge?: MenuItem[];
	// What's in it and the lookup to add more, shown while it's open.
	body: ReactNode;
}

interface GroupManagerProps {
	groups: ManagedGroup[];
	picked: number;
	// Makes a group - from what's picked, when anything is.
	onCreate?: (name: string) => Promise<unknown>;
	noun: string;
}

// The groups of a collection, to make, rename, open, delete, show or hide, and
// fill. Shared by the Annotations and Cell Count Groups tabs so both work the same.
function GroupManager({ groups, picked, onCreate, noun }: GroupManagerProps) {
	const [open, setOpen] = useState<string | null>(null);
	const [renaming, setRenaming] = useState<string | null>(null);
	const [name, setName] = useState("");
	const [busy, setBusy] = useState(false);
	const keyOf = (group: ManagedGroup) => group.id ?? "";

	const create = () => {
		const tidy = name.trim();
		if (!tidy || busy || !onCreate) return;
		setBusy(true);
		onCreate(tidy)
			.then(() => setName(""))
			.catch(() => {})
			.finally(() => setBusy(false));
	};

	return (
		<section className="pn-sec gm">
			<h3 className="pn-sec-h">
				Groups <span className="pn-count">{groups.filter((g) => g.id !== null).length}</span>
			</h3>
			{onCreate && (
				<form
					className="gm-new"
					onSubmit={(e) => {
						e.preventDefault();
						create();
					}}
				>
					<input
						className="pn-field"
						aria-label="New group name"
						placeholder="New group"
						value={name}
						maxLength={64}
						onChange={(e) => setName(e.target.value)}
					/>
					<button type="submit" className="pn-btn pn-btn-primary" disabled={busy || !name.trim()}>
						{picked > 0 ? `Make from ${picked.toLocaleString()} picked` : "Make"}
					</button>
				</form>
			)}
			{groups.length === 0 ? (
				<p className="pn-meta gm-empty">No {noun}s yet</p>
			) : (
				<ul className="gl gm-list">
					{groups.map((group) => {
						const key = keyOf(group);
						const isOpen = open === key;
						const menu = managedGroupItems({
							...group,
							picked,
							onRename: group.onRename && (() => {
								setName("");
								setRenaming(key);
							}),
						});
						return (
							<li key={key} className="gl-group">
								<RightClickRow label={`Options for ${group.name}`} items={menu} className="pn-row gl-group-h">
									{renaming === key && group.onRename ? (
										<RenameField
											name={group.name}
											onDone={(next) => {
												setRenaming(null);
												if (next && next !== group.name) group.onRename!(next).catch(() => {});
											}}
										/>
									) : (
										<button type="button" className="pn-row-main" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : key)}>
											<Icon svg={isOpen ? chevronDownSvg : chevronRightSvg} size={10} className="gl-chevron" />
											<span
												className={`gl-swatch${group.id === null ? " loose" : ""}`}
												style={group.colour ? { background: group.colour } : undefined}
											/>
											<span className="gl-group-name">{censorText(group.name)}</span>
											<span className="pn-count">{group.count.toLocaleString()}</span>
										</button>
									)}
									{group.eye ? (
										<button
											type="button"
											className={`pn-ib${group.eye.on ? " on" : ""}`}
											aria-label={censorText(group.eye.label)}
											aria-pressed={group.eye.on}
											title={group.eye.disabledReason}
											disabled={!!group.eye.disabledReason}
											onClick={group.eye.onToggle}
										>
											<Icon svg={group.eye.on ? eyeSvg : eyeOffSvg} size={16} />
										</button>
									) : (
										<span className="gl-slot" />
									)}
									{menu.length > 0 ? <MoreMenu label={`More options for ${group.name}`} items={menu} /> : <span className="gl-slot" />}
								</RightClickRow>
								{isOpen && <div className="gm-body">{group.body}</div>}
							</li>
						);
					})}
				</ul>
			)}
		</section>
	);
}

function RenameField({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
	const [text, setText] = useState(name);
	return (
		<form
			className="gm-rename"
			onSubmit={(e) => {
				e.preventDefault();
				onDone(text.trim() || null);
			}}
		>
			<input
				className="pn-field"
				aria-label={censorText(`Rename ${name}`)}
				value={text}
				maxLength={64}
				autoFocus
				onChange={(e) => setText(e.target.value)}
				onBlur={() => onDone(text.trim() || null)}
				onKeyDown={(e) => {
					if (e.key === "Escape") onDone(null);
				}}
			/>
		</form>
	);
}

interface Member {
	id: string;
	glyph: ReactNode;
	name: string;
	meta?: string;
}

// A member's right-click menu, by its id.
type MemberMenu = (id: string) => MenuItem[];

function MemberRow({ member, noun, menu, children }: { member: Member; noun: string; menu?: MemberMenu; children?: ReactNode }) {
	const { onContextMenu, popup, isOpen } = useRightClickMenu(`Options for ${member.name || `this ${noun}`}`, menu && (() => menu(member.id)));
	return (
		<li className={`gm-member${isOpen ? " menu-open" : ""}`} onContextMenu={onContextMenu}>
			<span className="gl-glyph">{member.glyph}</span>
			<span className="gl-text">
				<span className="gl-name">{censorText(member.name) || `Unnamed ${noun}`}</span>
				{member.meta && <span className="pn-meta gl-meta">{member.meta}</span>}
			</span>
			{children}
			{popup}
		</li>
	);
}

interface GroupMembersProps {
	members: Member[];
	more: number;
	onRemove?: (id: string) => void;
	menu?: MemberMenu;
	noun: string;
}

// What's in a group, each with a button to take it out.
function GroupMembers({ members, more, onRemove, menu, noun }: GroupMembersProps) {
	if (members.length === 0) return <p className="pn-meta gm-note">Nothing in it yet</p>;
	return (
		<ul className="gm-members">
			{members.map((m) => (
				<MemberRow key={m.id} member={m} noun={noun} menu={menu}>
					{onRemove && (
						<button
							type="button"
							className="pn-ib"
							aria-label={`Take ${censorText(m.name) || `this ${noun}`} out of the group`}
							title="Take out"
							onClick={() => onRemove(m.id)}
						>
							<Icon svg={closeSvg} size={14} />
						</button>
					)}
				</MemberRow>
			))}
			{more > 0 && <li className="pn-meta gm-note">+{more.toLocaleString()} more</li>}
		</ul>
	);
}

// Finding things to put in a group - type, then Add.
function GroupLookup({
	search,
	onSearch,
	results,
	onAdd,
	menu,
	status,
	noun,
}: {
	search: string;
	onSearch: (search: string) => void;
	results: Member[];
	onAdd: (id: string) => void;
	menu?: MemberMenu;
	status?: "loading" | "ready" | "error";
	noun: string;
}) {
	return (
		<div className="gm-lookup">
			<input
				type="search"
				className="pn-field"
				aria-label={`Find ${noun}s to add`}
				placeholder={`Find ${noun}s to add`}
				value={search}
				onChange={(e) => onSearch(e.target.value)}
			/>
			{search.trim() &&
				(status === "error" ? (
					<p className="pn-meta gm-note">Couldn't search</p>
				) : results.length === 0 ? (
					<p className="pn-meta gm-note">{status === "loading" ? "Searching..." : "No matches"}</p>
				) : (
					<ul className="gm-members">
						{results.map((m) => (
							<MemberRow key={m.id} member={m} noun={noun} menu={menu}>
								<button type="button" className="pn-btn gm-add" onClick={() => onAdd(m.id)}>
									Add
								</button>
							</MemberRow>
						))}
					</ul>
				))}
		</div>
	);
}

export { GroupManager, GroupMembers, GroupLookup };
export type { ManagedGroup, Member };
