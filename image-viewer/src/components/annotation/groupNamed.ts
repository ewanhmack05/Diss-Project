interface NamedGroup {
	id: string;
	name: string;
}

const tidy = (name: string) => name.trim().toLowerCase();

// The group called this, however it's typed.
function findGroup<T extends { name: string }>(groups: readonly T[], name: string): T | undefined {
	return groups.find((group) => tidy(group.name) === tidy(name));
}

// The id of the group called this, made if there isn't one. Asked again while
// it's still being made, it waits for that one rather than making another.
// Null for no name, or if it couldn't be made - what's going in it is still
// worth saving.
function groupNamed(name: string, groups: readonly NamedGroup[], making: Map<string, Promise<string | null>>, make: (name: string) => Promise<NamedGroup>): Promise<string | null> {
	const key = tidy(name);
	if (!key) return Promise.resolve(null);
	const there = findGroup(groups, name);
	if (there) return Promise.resolve(there.id);
	const started = making.get(key);
	if (started) return started;
	const made = make(name.trim())
		.then((group) => group.id)
		.catch(() => null)
		.finally(() => making.delete(key));
	making.set(key, made);
	return made;
}

export { findGroup, groupNamed };
