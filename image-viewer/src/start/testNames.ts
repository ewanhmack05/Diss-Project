import parts from "./testNames.json";

// The made up names the study's accounts have. scripts/study_accounts.py makes
// an account for each from the same file, so the two can't disagree.
interface TestName {
	name: string;
	username: string;
}

const TEST_NAMES: readonly TestName[] = parts.first.flatMap((first) =>
	parts.last.map((last) => ({ name: `${first} ${last}`, username: `${first}.${last}`.toLowerCase() })),
);

const KEY = "study-test-name";

// Any but the one they have.
function pickName(besides?: TestName, random: () => number = Math.random): TestName {
	const others = TEST_NAMES.filter((name) => name !== besides);
	return others[Math.floor(random() * others.length)];
}

// Storage can be turned off - they just get another name next time.
function rememberName(storage: Storage | undefined, { username }: TestName): void {
	try {
		storage?.setItem(KEY, username);
	} catch {
		// Nothing to do.
	}
}

function rememberedName(storage: Storage | undefined): TestName | undefined {
	try {
		const username = storage?.getItem(KEY);
		return TEST_NAMES.find((name) => name.username === username);
	} catch {
		return undefined;
	}
}

export { TEST_NAMES, pickName, rememberedName, rememberName };
export type { TestName };
