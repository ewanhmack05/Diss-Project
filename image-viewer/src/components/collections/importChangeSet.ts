import { newChangeSet } from "../annotation/bulk";

const sent = new WeakMap<object, Map<string, string>>();

// The same each time one file's sent to one collection. So when the answer never
// arrives and it's sent again, annotation-store knows it's got it already.
function importChangeSet(parsed: object, collectionId: string): string {
	const byCollection = sent.get(parsed) ?? new Map<string, string>();
	sent.set(parsed, byCollection);
	const changeSet = byCollection.get(collectionId) ?? newChangeSet();
	byCollection.set(collectionId, changeSet);
	return changeSet;
}

export { importChangeSet };
