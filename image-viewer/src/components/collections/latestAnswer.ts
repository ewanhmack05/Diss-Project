// Answers to the same question can come back in any order. An older one after a
// newer one is out of date, so it isn't used. One that never comes doesn't stop
// an older one counting.
class LatestAnswer {
	private asked = 0;
	private used = 0;

	ask(): number {
		return ++this.asked;
	}

	// Whether to use it.
	answer(number: number): boolean {
		if (number <= this.used) return false;
		this.used = number;
		return true;
	}

	// Moved to another slide, so nothing asked before now is any use.
	forget(): void {
		this.used = this.asked;
	}
}

export { LatestAnswer };
