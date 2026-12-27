import { describe, expect, it, vi } from "vitest";
import { detailsItems, problemItems } from "./accountMenus";

const alice = { id: "u1", name: "Alice Moore", username: "alice", email: "alice@example.test" };
const labels = (items: { label: string }[]) => items.map((item) => item.label);

describe("detailsItems", () => {
	it("copies each of your details", () => {
		const copy = vi.fn();
		const items = detailsItems(alice, vi.fn(), copy);
		expect(labels(items)).toEqual(["Copy name", "Copy username", "Copy email"]);
		items.forEach((item) => item.onSelect!());
		expect(copy.mock.calls).toEqual([
			["Alice Moore", "your name"],
			["alice", "your username"],
			["alice@example.test", "your email"],
		]);
	});

	it("leaves the email out when there isn't one", () => {
		expect(labels(detailsItems({ ...alice, email: undefined }, vi.fn(), vi.fn()))).toEqual(["Copy name", "Copy username"]);
	});

	it("only offers a guest an account", () => {
		const onMakeAccount = vi.fn();
		const guest = { ...alice, username: "", email: "", guest: { sessionId: "s1", slideId: "012", inviteCode: "abc" } };
		const items = detailsItems(guest, onMakeAccount, vi.fn());
		expect(labels(items)).toEqual(["Make an account"]);
		items[0].onSelect!();
		expect(onMakeAccount).toHaveBeenCalledOnce();
	});
});

describe("problemItems", () => {
	it("copies what went wrong, and has nothing when nothing did", () => {
		const copy = vi.fn();
		problemItems("Ask an admin.", copy)[0].onSelect!();
		expect(copy).toHaveBeenCalledWith("Ask an admin.", "the message");
		expect(problemItems(null, copy)).toEqual([]);
	});
});
