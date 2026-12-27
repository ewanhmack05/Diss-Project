import { describe, expect, it, vi } from "vitest";
import type { MenuItem } from "../panel/menuItems";
import { countLineItems, everyoneItems, inviteItems, inviteSettingsItems, leadingItems } from "./realtimeMenus";

// Disabled ones in brackets.
const labels = (items: MenuItem[]) => items.map(({ label, disabled }) => (disabled ? `(${label})` : label));
const find = (items: MenuItem[], label: string) => items.find((item) => item.label === label)!;
const pick = (items: MenuItem[], label: string) => find(items, label).onSelect!();

const invite = (over: { role?: "editor" | "viewer"; busy?: boolean } = {}) => ({
	role: "editor" as const,
	hours: 24,
	busy: false,
	change: vi.fn(),
	make: vi.fn(),
	stop: vi.fn(),
	...over,
});

describe("inviteItems", () => {
	it("switches who the link lets in, and keeps how long it lasts", () => {
		const edit = invite();
		expect(labels(inviteItems(edit))).toEqual(["Make it view only", "Change when it expires", "Stop this link"]);
		pick(inviteItems(edit), "Make it view only");
		expect(edit.change).toHaveBeenCalledWith("viewer", 24);

		const view = invite({ role: "viewer" });
		pick(inviteItems(view), "Let people edit");
		expect(view.change).toHaveBeenCalledWith("editor", 24);
	});

	it("changes when it expires, and keeps who it lets in", () => {
		const view = invite({ role: "viewer" });
		const { items } = find(inviteItems(view), "Change when it expires");
		expect(labels(items!)).toEqual(["In 1 hour", "In 24 hours", "In 7 days"]);
		pick(items!, "In 7 days");
		expect(view.change).toHaveBeenCalledWith("viewer", 168);
	});

	it("waits for the last change", () => {
		expect(labels(inviteItems(invite({ busy: true })))).toEqual(["(Make it view only)", "(Change when it expires)", "(Stop this link)"]);
	});
});

describe("inviteSettingsItems", () => {
	it("has what Settings has no button for", () => {
		const inv = invite();
		const copy = vi.fn();
		const items = inviteSettingsItems(inv, "https://x/?invite=abc", "abc", copy);
		expect(labels(items)).toEqual(["Copy invite link", "Copy invite code", "Make a new link", "Stop this link"]);
		pick(items, "Copy invite link");
		expect(copy).toHaveBeenLastCalledWith("https://x/?invite=abc", "the invite link");
		pick(items, "Copy invite code");
		expect(copy).toHaveBeenLastCalledWith("abc", "the invite code");
		pick(items, "Make a new link");
		pick(items, "Stop this link");
		expect(inv.make).toHaveBeenCalledOnce();
		expect(inv.stop).toHaveBeenCalledOnce();
	});

	it("can still copy while the link's changing", () => {
		expect(labels(inviteSettingsItems(invite({ busy: true }), "", "", vi.fn()))).toEqual(["Copy invite link", "Copy invite code", "(Make a new link)", "(Stop this link)"]);
	});
});

describe("countLineItems", () => {
	it("opens the count, and copies a shared one's cells", () => {
		const copy = vi.fn();
		const items = countLineItems(vi.fn(), 212, copy);
		expect(labels(items)).toEqual(["Open Cell Count", "Copy the number of cells"]);
		pick(items, "Copy the number of cells");
		expect(copy).toHaveBeenCalledWith("212", "the number of cells");
	});

	it("has no number for a comparison, but does for a shared count with none yet", () => {
		expect(labels(countLineItems(vi.fn(), null, vi.fn()))).toEqual(["Open Cell Count"]);
		expect(labels(countLineItems(null, 0, vi.fn()))).toEqual(["Copy the number of cells"]);
	});

	it("has nothing for someone who can only look at a comparison", () => {
		expect(countLineItems(null, null, vi.fn())).toEqual([]);
	});
});

describe("everyoneItems", () => {
	it("shows or hides everyone's box", () => {
		const onShowAll = vi.fn();
		pick(everyoneItems(false, onShowAll), "Show all");
		expect(onShowAll).toHaveBeenLastCalledWith(true);
		pick(everyoneItems(false, onShowAll), "Hide all");
		expect(onShowAll).toHaveBeenLastCalledWith(false);
	});

	it("can't while everyone's are hidden", () => {
		expect(labels(everyoneItems(true, vi.fn()))).toEqual(["(Show all)", "(Hide all)"]);
	});
});

describe("leadingItems", () => {
	it("stops leading, or switches to the other way of doing it", () => {
		const onMode = vi.fn();
		expect(labels(leadingItems("follow", onMode))).toEqual(["Let everyone move freely", "Switch to Present"]);
		expect(labels(leadingItems("present", onMode))).toEqual(["Let everyone move freely", "Switch to Follow me"]);
		pick(leadingItems("present", onMode), "Let everyone move freely");
		expect(onMode).toHaveBeenLastCalledWith("free");
		pick(leadingItems("present", onMode), "Switch to Follow me");
		expect(onMode).toHaveBeenLastCalledWith("follow");
		pick(leadingItems("follow", onMode), "Switch to Present");
		expect(onMode).toHaveBeenLastCalledWith("present");
	});
});
