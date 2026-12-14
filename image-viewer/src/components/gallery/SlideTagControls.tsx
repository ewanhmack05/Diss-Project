import { useEffect, useId, useState, type FormEvent } from "react";
import { useDialogContext } from "../../context/DialogContext";
import { useMessagingContext } from "../../context/MessagingContext";
import SavedPager from "../saved/SavedPager";
import { changeLine, existingTag, missingSlides, slidesText, tagsOnSlides, tidyTag, type SlideTagChange } from "./slideTags";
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
				className="gallery-search-input"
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
			<button type="submit" className="gallery-bar-button" disabled={!tag || saving}>
				{submit}
			</button>
			{onCancel && (
				<button type="button" className="gallery-bar-button gallery-bar-button--plain" onClick={onCancel}>
					Cancel
				</button>
			)}
		</form>
	);
}

interface PickedBarProps {
	slideTags: SlideTags;
	picked: string[];
	onDone: () => void;
}

// What to do with the slides picked in select mode: tag them, or take a tag
// some of them have off.
function PickedBar({ slideTags, picked, onDone }: PickedBarProps) {
	const on = tagsOnSlides(slideTags.tags, picked);
	const takeOff = (tag: string) => {
		const having = slideTags.tags.find((view) => view.tag === tag)?.slideIds.filter((id) => picked.includes(id)) ?? [];
		if (having.length > 0) void slideTags.remove(having, tag);
	};
	return (
		<div className="gallery-picked" role="toolbar" aria-label="Picked slides">
			<span className="gallery-bar-text">{picked.length === 0 ? "Pick slides to tag" : `${slidesText(picked.length)} picked`}</span>
			{picked.length > 0 && slideTags.status === "ready" && (
				<TagForm
					label="Tag them"
					submit="Add tag"
					suggest={slideTags.tags.map(({ tag }) => tag)}
					onSave={(tag) => slideTags.add(picked, tag)}
				/>
			)}
			{on.length > 0 && (
				<select className="gallery-select" aria-label="Take a tag off the picked slides" value="" onChange={(e) => takeOff(e.target.value)}>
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
			<button type="button" className="gallery-bar-button gallery-bar-button--plain" onClick={onDone}>
				Done
			</button>
		</div>
	);
}

interface TagListProps {
	slideTags: SlideTags;
	slides: GallerySlide[];
	// Narrow the gallery to just this tag.
	onShow: (tag: string) => void;
	// After a rename, merge or delete, so a filter on it follows.
	onRenamed: (from: string, to: string | null) => void;
	onBack: () => void;
}

// Every tag, with how many slides have it, and renaming (into another tag
// merges them), sending and deleting it. Renaming and deleting can be put
// back, from the toast or the history.
function TagList({ slideTags, slides, onShow, onRenamed, onBack }: TagListProps) {
	const { showDialog } = useDialogContext();
	const { status: messaging, sendToSomeone } = useMessagingContext();
	const [renaming, setRenaming] = useState<string | null>(null);
	const [history, setHistory] = useState(false);
	const all = slideTags.tags.map(({ tag }) => tag);

	if (history) return <TagHistory slideTags={slideTags} onBack={() => setHistory(false)} />;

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
		<div className="gallery-history">
			<div className="gallery-picked">
				<button type="button" className="gallery-bar-button" onClick={onBack}>
					Back to slides
				</button>
				<button type="button" className="gallery-bar-button" onClick={() => setHistory(true)}>
					Tag history
				</button>
			</div>
			{slideTags.status === "error" && <p className="gallery-note">Couldn't load the tags.</p>}
			{slideTags.status === "ready" && slideTags.tags.length === 0 && (
				<p className="gallery-note">No slide has a tag yet. Press Select, pick some slides and tag them.</p>
			)}
			<ul className="gallery-history-list themed-scroll">
				{slideTags.tags.map(({ tag, slideIds }) => {
					const missing = missingSlides(slides, slideIds).length;
					return (
						<li key={tag} className="gallery-history-row">
							{renaming === tag ? (
								<TagForm label="New name" start={tag} submit="Rename" suggest={all} onSave={(to) => rename(tag, to)} onCancel={() => setRenaming(null)} />
							) : (
								<>
									<span className="gallery-history-line">
										<span className="gallery-tag-name">{tag}</span>
										<span className="gallery-bar-text">
											{slidesText(slideIds.length)}
											{missing > 0 ? ` · ${missing.toLocaleString("en-GB")} not on this tile server` : ""}
										</span>
									</span>
									<span className="gallery-tag-actions">
										<button type="button" className="gallery-bar-button" onClick={() => onShow(tag)}>
											Show
										</button>
										<button type="button" className="gallery-bar-button" onClick={() => setRenaming(tag)}>
											Rename
										</button>
										{messaging !== "off" && (
											<button
												type="button"
												className="gallery-bar-button"
												title={`Send the slides tagged ${tag} to someone`}
												onClick={() => sendToSomeone({ label: `Tag: ${tag}`, slideTag: { tag, slideIds } })}
											>
												Send
											</button>
										)}
										<button type="button" className="gallery-bar-button gallery-bar-button--danger" onClick={() => confirmDelete(tag, slideIds.length)}>
											Delete
										</button>
									</span>
								</>
							)}
						</li>
					);
				})}
			</ul>
		</div>
	);
}

const HISTORY_PAGE = 20;

// Every change to tags by anyone, newest first, each with a Put back if it
// took anything off or renamed.
function TagHistory({ slideTags, onBack }: { slideTags: SlideTags; onBack: () => void }) {
	const { api, restore, reload } = slideTags;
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
		<div className="gallery-history">
			<div className="gallery-picked">
				<button type="button" className="gallery-bar-button" onClick={onBack}>
					Back to tags
				</button>
				<button
					type="button"
					className="gallery-bar-button gallery-bar-button--plain"
					onClick={() => {
						reload();
						setLoads((count) => count + 1);
					}}
				>
					Refresh
				</button>
			</div>
			{failed && <p className="gallery-note">Couldn't load the tag history.</p>}
			{!failed && changes === null && <p className="gallery-note">Loading…</p>}
			{!failed && changes?.length === 0 && <p className="gallery-note">Nobody's tagged a slide yet.</p>}
			{!failed && changes && changes.length > 0 && (
				<ul className="gallery-history-list themed-scroll">
					{changes.map((change) => (
						<li key={change.id} className="gallery-history-row">
							<span className="gallery-history-line">
								{changeLine(change)}
								<time className="gallery-bar-text" dateTime={change.created}>
									{new Date(change.created).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
								</time>
							</span>
							{change.canPutBack && (
								<button type="button" className="gallery-bar-button" onClick={() => void putBack(change.id)}>
									Put back
								</button>
							)}
						</li>
					))}
				</ul>
			)}
			<div className="gallery-pager">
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
	const why = status === "ready" ? `No slide is tagged ${sent.tag} any more - it's been deleted or renamed since it was sent.` : `Couldn't look up ${sent.tag}.`;
	return (
		<div className="gallery-sent">
			<p className="gallery-sent-text">
				{why} These are the {slidesText(sent.slideIds.length)} that had it then
				{missing.length > 0 ? `, ${missing.length.toLocaleString("en-GB")} of them not on this tile server` : ""}.
			</p>
			<div className="gallery-sent-actions">
				{onTag && sent.slideIds.length > 0 && (
					<button
						type="button"
						className="gallery-bar-button"
						disabled={tagging}
						onClick={() => {
							setTagging(true);
							void onTag().finally(() => setTagging(false));
						}}
					>
						Tag them {sent.tag} again
					</button>
				)}
				<button type="button" className="gallery-bar-button gallery-bar-button--plain" onClick={onClear}>
					Show all slides
				</button>
			</div>
		</div>
	);
}

export { PickedBar, SentTagNote, TagList };
