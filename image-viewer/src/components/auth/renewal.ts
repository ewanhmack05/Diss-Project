const RETRY_MIN_MS = 2000;
const RETRY_MAX_MS = 30000;

// Keycloak's answer when there's no session left to renew. Asking again can't
// change it, unlike not getting through.
function isOver(error: unknown): boolean {
	return !!error && typeof error === "object" && "error" in error && error.error === "invalid_grant";
}

// The sign-in library only tries once to renew a token before it runs out. This
// carries on trying, and says when the token's run out with nothing to replace
// it - which isn't a reason to leave the page, and whatever's being done on it.
class Renewal {
	private readonly renew: () => Promise<unknown>;
	private readonly ranOut: (out: boolean) => void;
	private timer: ReturnType<typeof setTimeout> | undefined;
	private retryMs = RETRY_MIN_MS;
	private expiredAlready = false;
	private stopped = false;

	constructor(renew: () => Promise<unknown>, ranOut: (out: boolean) => void) {
		this.renew = renew;
		this.ranOut = ranOut;
	}

	// The library's one go didn't work.
	failed(error: unknown): void {
		if (this.expiredAlready) this.ranOut(true);
		if (this.stopped || this.timer !== undefined || isOver(error)) return;
		this.timer = setTimeout(() => this.tryNow(), this.retryMs);
		this.retryMs = Math.min(this.retryMs * 2, RETRY_MAX_MS);
	}

	// One more go before saying so, as a laptop that's been asleep finds out late.
	expired(): void {
		this.expiredAlready = true;
		this.tryNow();
	}

	renewed(): void {
		this.clear();
		this.retryMs = RETRY_MIN_MS;
		this.expiredAlready = false;
		this.ranOut(false);
	}

	stop(): void {
		this.stopped = true;
		this.clear();
	}

	private tryNow(): void {
		this.clear();
		this.renew().then(
			() => !this.stopped && this.renewed(),
			(error: unknown) => !this.stopped && this.failed(error),
		);
	}

	private clear(): void {
		clearTimeout(this.timer);
		this.timer = undefined;
	}
}

export { Renewal, RETRY_MAX_MS, RETRY_MIN_MS };
