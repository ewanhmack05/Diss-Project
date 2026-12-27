import { useEffect, useId, useState, type FormEvent } from "react";
import { useDialogContext } from "../../context/DialogContext";
import SavedPager from "../saved/SavedPager";
import { ListRow } from "../panel/GroupedList";
import type { MenuItem } from "../panel/menuItems";
import { RightClickRow, useRightClickMenu } from "../panel/RightClickMenu";
import { useCopyText } from "../panel/useCopyText";
import Icon from "../../icons/Icon";
import tagSvg from "../../icons/tag.svg?raw";
import chevronLeftSvg from "../../icons/chevron-left.svg?raw";
import { historyMenuItems, pickedCountMenuItems, tagRowMenuItems } from "./slideMenu";
import { changeLine, existingTag, missingSlides, slidesIn, slidesText, tagsOnSlides, tidyTag, type SlideTagChange } from "./slideTags";
import type { SlideTags } from "./useSlideTags";
import type { GallerySlide } from "./slides";

const MAX_TAG = 64;

interface TagFormProps {
	label: string;
	start?: string;
	submit: string;
	// Existing tags to pick from as you type.
	suggest: string[];
	onSave: (tag: string) => Promise<unknown>;
	onCancel?: () => void;
}

// A tag typed in place - for tagging slides, or renaming one.
function TagForm({ label, start = "", submit, suggest, onSave, onCancel }: TagFormProps) {
	const listId = useId();
	const [typed, setTyped] = useState(start);
	const [saving, setSaving] = useState(false);
	const tag = tidyTag(typed);
	const save = (e: FormEvent) => {
		e.preventDefault();
		if (!tag || saving) return;
		setSaving(true);
		void onSave(tag)
			.then((saved) => saved !== false && !onCancel && setTyped(""))
			.finally(() => setSaving(false));
	};
	return (
		<form className="gallery-tag-form" onSubmit={save}>
			<input
				className="pn-field"
				aria-label={label}
				placeholder={label}
				list={listId}
				value={typed}
				maxLength={MAX_TAG}
				autoFocus={!!onCancel}
				onChange={(e) => setTyped(e.target.value)}
				onKeyDown={(e) => e.key === "Escape" && onCancel?.()}
			/>
			<datalist id={listId}>
				{suggest.map((existing) => (
					<option key={existing} value={existing} />
				))}
			</datalist>
			<button type="submit" className="pn-btn pn-btn-primary" disabled={!tag || saving}>
				{submit}
			</button>
			{onCancel && (
				<button type="button" className="pn-btn" onClick={onCancel}>
					Cancel
				</button>
			)}
		</form>
	);
}

interface PickedBarProps {
	slideTags: SlideTags;
	picked: string[];
	onTakeOff: (tag: string) => void;
	selectAll: MenuItem;
	onUnselectAll: () => void;
	onDone: () => void;
}

// What to do with the slides picked in select mode: tag them, or take a tag
// some of them have off.
function PickedBar({ slideTags, picked, onTakeOff, selectAll, onUnselectAll, onDone }: PickedBarProps) {
	const on = tagsOnSlides(slideTags.tags, picked);
	const { onContextMenu, popup } = useRightClickMenu("Options for picked slides", pickedCountMenuItems(picked.length, selectAll, onUnselectAll));
	return (
		<div className="pn-foot gallery-picked" role="toolbar" aria-label="Picked slides">
			<span className="pn-meta" onContextMenu={onContextMenu}>
				{picked.length === 0 ? "Pick slides to tag" : `${slidesText(picked.length)} picked`}
			</span>
			{popup}
			{picked.length > 0 && slideTags.status === "ready" && (
				<TagForm label="Tag them" submit="Add tag" suggest={slideTags.tags.map(({ tag }) => tag)} onSave={(tag) => slideTags.add(picked, tag)} />
			)}
			{on.length > 0 && (
				<select className="pn-field" aria-label="Take a tag off the picked slides" value="" onChange={(e) => onTakeOff(e.target.value)}>
					<option value="" disabled>
						Take off…
					</option>
					{on.map(({ tag, count }) => (
						<option key={tag} value={tag}>
							{tag} ({count.toLocaleString("en-GB")})
						</option>
					))}
				</select>
			)}
			<button type="button" className="pn-btn" onClick={onDone}>
				Done
			</button>
		</div>
	);
}

function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
	return (
		<button type="button" className="pn-btn" onClick={onClick}>
			<Icon svg={chevronLeftSvg} size={12} />
			{label}
		</button>
	);
}

interface TagListProps {
	slideTags: SlideTags;
	slides: GallerySlide[];
	// Narrow the gallery to just this tag.
	onShow: (tag: string) => void;
	// Start selecting, with these picked.
	onSelect: (slideIds: string[]) => void;
	// Null with messages off.
	onSend: ((tag: string) => void) | null;
	// After a rename, merge or delete, so a filter on it follows.
	onRenamed: (from: string, to: string | null) => void;
	onBack: () => void;
	onHistory: () => void;
}

// Every tag, with how many slides have it. Click one to show its slides; its
// menu selects its slides, renames it (into another tag merges them), sends it or deletes it.
// Renaming and deleting can be put back, from the toast or the history.
function TagList({ slideTags, slides, onShow, onSelect, onSend, onRenamed, onBack, onHistory }: TagListProps) {
	const { showDialog } = useDialogContext();
	const [renaming, setRenaming] = useState<string | null>(null);
	const all = slideTags.tags.map(({ tag }) => tag);

	const rename = async (from: string, typed: string) => {
		const into = existingTag(slideTags.tags, typed);
		const run = async (to: string) => {
			if (await slideTags.rename(from, to)) {
				setRenaming(null);
				onRenamed(from, to);
			}
		};
		if (!into || into === from || into.toLowerCase() === from.toLowerCase()) return run(typed);
		showDialog({
			title: `Merge ${from} into ${into}?`,
			message: `Every slide tagged ${from} is tagged ${into} instead, and ${from} goes. It can be put back.`,
			actions: [{ label: "Merge", variant: "accent", onClick: () => void run(into) }, { label: "Cancel" }],
		});
	};

	const confirmDelete = (tag: string, count: number) =>
		showDialog({
			title: `Delete ${tag}?`,
			message: `It comes off all ${slidesText(count)} for everyone. The slides stay, and it can be put back from the tag history.`,
			actions: [
				{
					label: "Delete tag",
					variant: "danger",
					onClick: () => void slideTags.deleteTag(tag).then((done) => done && onRenamed(tag, null)),
				},
				{ label: "Cancel" },
			],
		});

	return (
		<div className="gallery-view">
			<div className="gallery-view-bar">
				<BackButton label="Slides" onClick={onBack} />
				<button type="button" className="pn-btn" onClick={onHistory}>
					Tag history
				</button>
			</div>
			<div className="gallery-view-body themed-scroll">
				{slideTags.status === "error" && <p className="pn-empty">Couldn't load the tags.</p>}
				{slideTags.status === "ready" && slideTags.tags.length === 0 && <p className="pn-empty">No tags yet. Select slides to tag them.</p>}
				<ul className="gallery-list" aria-label="Tags">
					{slideTags.tags.map(({ tag, slideIds }) => {
						const here = slidesIn(slides, slideIds);
						const missing = missingSlides(slides, slideIds).length;
						if (renaming === tag) {
							return (
								<li key={tag} className="gallery-list-form">
									<TagForm
										label="New name"
										start={tag}
										submit="Rename"
										suggest={all}
										onSave={(to) => rename(tag, to)}
										onCancel={() => setRenaming(null)}
									/>
								</li>
							);
						}
						return (
							<ListRow
								key={tag}
								glyph={<Icon svg={tagSvg} size={14} />}
								name={tag}
								meta={`${slidesText(slideIds.length)}${missing > 0 ? ` · ${missing.toLocaleString("en-GB")} not here` : ""}`}
								open={false}
								onOpen={() => onShow(tag)}
								menu={tagRowMenuItems({
									here: here.length,
									onSelectSlides: () => onSelect(here.map(({ id }) => id)),
									onRename: () => setRenaming(tag),
									onSend: onSend && (() => onSend(tag)),
									onDelete: () => confirmDelete(tag, slideIds.length),
								})}
							/>
						);
					})}
				</ul>
			</div>
		</div>
	);
}

const HISTORY_PAGE = 20;

// Every change to tags by anyone, newest first, each with a Put back if it
// took anything off or renamed.
function TagHistory({ slideTags, onShow, onBack }: { slideTags: SlideTags; onShow: (tag: string) => void; onBack: () => void }) {
	const { api, restore, reload } = slideTags;
	const copyText = useCopyText();
	const all = slideTags.tags.map(({ tag }) => tag);
	const [page, setPage] = useState(0);
	const [changes, setChanges] = useState<SlideTagChange[] | null>(null);
	const [total, setTotal] = useState(0);
	const [failed, setFailed] = useState(false);
	const [loads, setLoads] = useState(0);

	useEffect(() => {
		let cancelled = false;
		Promise.all([api.history(page * HISTORY_PAGE, HISTORY_PAGE), api.historyTotal()])
			.then(([list, count]) => {
				if (cancelled) return;
				setChanges(list);
				setTotal(count);
				setFailed(false);
			})
			.catch(() => !cancelled && setFailed(true));
		return () => {
			cancelled = true;
		};
	}, [api, page, loads]);

	const putBack = async (id: string) => {
		if (await restore(id)) setLoads((count) => count + 1);
	};

	return (
		<div className="gallery-view">
			<div className="gallery-view-bar">
				<BackButton label="Tags" onClick={onBack} />
				<button
					type="button"
					className="pn-btn"
					onClick={() => {
						reload();
						setLoads((count) => count + 1);
					}}
				>
					Refresh
				</button>
			</div>
			<div className="gallery-view-body themed-scroll">
				{failed && <p className="pn-empty">Couldn't load the tag history.</p>}
				{!failed && changes === null && <p className="pn-empty">Loading…</p>}
				{!failed && changes?.length === 0 && <p className="pn-empty">No tag changes yet.</p>}
				{!failed && changes && changes.length > 0 && (
					<ul className="gallery-list" aria-label="Tag history">
						{changes.map((change) => (
							<li key={change.id}>
								<RightClickRow
									label="Options for this change"
									items={historyMenuItems(change, all, onShow, () => copyText(changeLine(change), "the change"))}
									className="pn-row gallery-history-row"
								>
									<span className="gallery-history-line">
										{changeLine(change)}
										<time className="pn-meta" dateTime={change.created}>
											{new Date(change.created).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
										</time>
									</span>
									{change.canPutBack && (
										<button type="button" className="pn-btn" onClick={() => void putBack(change.id)}>
											Put back
										</button>
									)}
								</RightClickRow>
							</li>
						))}
					</ul>
				)}
			</div>
			<div className="pn-foot gallery-pager">
				<SavedPager page={page} total={total} pageSize={HISTORY_PAGE} loading={changes === null} onPage={setPage} />
			</div>
		</div>
	);
}

interface SentTagNoteProps {
	sent: { tag: string; slideIds: string[] };
	slides: GallerySlide[];
	status: SlideTags["status"];
	// Null where tags can't be changed - docked, or a guest.
	onTag: (() => Promise<unknown>) | null;
	onClear: () => void;
}

// A tag opened from a message that no slide has any more - deleted or
// renamed since, or the tags couldn't be looked up: the slides that had it
// when it was sent, and a way to tag them again.
function SentTagNote({ sent, slides, status, onTag, onClear }: SentTagNoteProps) {
	const [tagging, setTagging] = useState(false);
	const missing = missingSlides(slides, sent.slideIds);
	const why = status === "ready" ? `${sent.tag} is gone.` : `Couldn't look up ${sent.tag}.`;
	return (
		<div className="gallery-sent">
			<p className="pn-note warn">
				{why} Showing the {slidesText(sent.slideIds.length)} that had it
				{missing.length > 0 ? ` (${missing.length.toLocaleString("en-GB")} not on this server)` : ""}.
			</p>
			<div className="gallery-sent-actions">
				{onTag && sent.slideIds.length > 0 && (
					<button
						type="button"
						className="pn-btn"
						disabled={tagging}
						onClick={() => {
							setTagging(true);
							void onTag().finally(() => setTagging(false));
						}}
					>
						Tag them again
					</button>
				)}
				<button type="button" className="pn-btn" onClick={onClear}>
					Show all slides
				</button>
			</div>
		</div>
	);
}

export { PickedBar, SentTagNote, TagHistory, TagList };
