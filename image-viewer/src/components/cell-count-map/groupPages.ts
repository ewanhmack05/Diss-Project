interface PageRun {
	cancelled: boolean;
}

// Which shown groups are having their pages fetched, or have had. One that's
// hidden stops, and showing it again starts from the beginning.
class GroupPages {
	private readonly runs = new Map<string, PageRun>();

	// The ones to start fetching.
	show(keys: ReadonlySet<string>): [string, PageRun][] {
		for (const [key, run] of this.runs) {
			if (keys.has(key)) continue;
			run.cancelled = true;
			this.runs.delete(key);
		}
		const fresh = [...keys].filter((key) => !this.runs.has(key)).map((key): [string, PageRun] => [key, { cancelled: false }]);
		for (const [key, run] of fresh) this.runs.set(key, run);
		return fresh;
	}

	// The counts have gone, so every group needs fetching again.
	forget(): void {
		for (const run of this.runs.values()) run.cancelled = true;
		this.runs.clear();
	}

	// Hidden and shown again since, so a newer fetch is still going.
	replaced(key: string, run: PageRun): boolean {
		return this.runs.has(key) && this.runs.get(key) !== run;
	}
}

export { GroupPages };
