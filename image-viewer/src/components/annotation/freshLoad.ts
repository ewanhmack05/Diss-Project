interface HasId {
	id: string;
}

// What's been added, changed or deleted between two versions of a list. Rows
// are replaced rather than edited, so a changed one is a different object.
function changedSince<T extends HasId>(before: T[], now: T[]): Set<string> {
	const was = new Map(before.map((row) => [row.id, row]));
	const changed = new Set<string>();
	for (const row of now) {
		if (was.get(row.id) !== row) changed.add(row.id);
		was.delete(row.id);
	}
	for (const id of was.keys()) changed.add(id);
	return changed;
}

// A load that's just come in, over what's on screen. It can be older than
// what was drawn, edited or deleted while it was on its way - started is the
// list as it was when it was asked for - so those stay as they are.
function mergeLoad<T extends HasId>(loaded: T[], started: T[], now: T[]): T[] {
	const changed = changedSince(started, now);
	if (changed.size === 0) return loaded;
	return [...loaded.filter((row) => !changed.has(row.id)), ...now.filter((row) => changed.has(row.id))];
}

export { changedSince, mergeLoad };
