import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuthContext } from "../../context/AuthContext";
import { useToastContext } from "../../context/ToastContext";
import { slideTagApi, slidesText, tagsBySlide, type SlideTagApi, type TagView } from "./slideTags";

type Status = "loading" | "ready" | "error" | "guest";

interface SlideTags {
	status: Status;
	tags: TagView[];
	// Each slide's tags, by id.
	bySlide: Map<string, string[]>;
	// Each change goes to the store, and the list becomes what it answers. A
	// failure is a toast, and resolves to false. Taking off, renaming and
	// deleting toast with a Put back.
	add: (slideIds: string[], tag: string) => Promise<boolean>;
	remove: (slideIds: string[], tag: string) => Promise<boolean>;
	rename: (tag: string, to: string) => Promise<boolean>;
	deleteTag: (tag: string) => Promise<boolean>;
	restore: (changeSetId: string) => Promise<boolean>;
	reload: () => void;
	api: SlideTagApi;
}

// The slide tags, loaded when the gallery opens and again with reload -
// someone else's changes show then, not as they happen. Guests don't get
// tags: they're in one session on one slide.
function useSlideTags(storeUrl: string): SlideTags {
	const { authFetch, user } = useAuthContext();
	const { addToast } = useToastContext();
	const api = useMemo(() => slideTagApi(authFetch, storeUrl), [authFetch, storeUrl]);
	const guest = !!user?.guest;
	const [status, setStatus] = useState<Exclude<Status, "guest">>("loading");
	const [tags, setTags] = useState<TagView[]>([]);
	const [loads, setLoads] = useState(0);

	useEffect(() => {
		if (guest) return;
		let cancelled = false;
		api.list()
			.then((list) => {
				if (cancelled) return;
				setTags(list);
				setStatus("ready");
			})
			.catch(() => {
				if (!cancelled) setStatus("error");
			});
		return () => {
			cancelled = true;
		};
	}, [api, guest, loads]);

	const reload = useCallback(() => setLoads((count) => count + 1), []);
	const bySlide = useMemo(() => tagsBySlide(tags), [tags]);

	// The list may be out of date - someone else renamed or deleted it - so
	// it's loaded again.
	const failed = useCallback(
		(error: unknown) => {
			addToast(error instanceof Error ? error.message : "That didn't work", "error");
			reload();
		},
		[addToast, reload],
	);

	const restore = useCallback(
		async (changeSetId: string) => {
			try {
				setTags(await api.restore(changeSetId));
				addToast("Put back", "success");
				return true;
			} catch (error) {
				failed(error);
				return false;
			}
		},
		[api, addToast, failed],
	);

	async function change(call: () => Promise<{ tags: TagView[]; changeSet: string | null }>, said?: string): Promise<boolean> {
		try {
			const { tags: now, changeSet } = await call();
			setTags(now);
			if (said) {
				addToast(said, "success", changeSet ? { actions: [{ label: "Put back", primary: true, onClick: () => void restore(changeSet) }] } : undefined);
			}
			return true;
		} catch (error) {
			failed(error);
			return false;
		}
	}

	return {
		status: guest ? "guest" : status,
		tags,
		bySlide,
		api,
		reload,
		restore,
		add: (slideIds, tag) => change(() => api.add(slideIds, [tag])),
		remove: (slideIds, tag) => change(() => api.remove(slideIds, [tag]), `Took ${tag} off ${slidesText(slideIds.length)}`),
		rename: (tag, to) => change(() => api.rename(tag, to), `Renamed ${tag} to ${to}`),
		deleteTag: (tag) => change(() => api.deleteTag(tag), `Deleted ${tag}`),
	};
}

export { useSlideTags };
export type { SlideTags };
