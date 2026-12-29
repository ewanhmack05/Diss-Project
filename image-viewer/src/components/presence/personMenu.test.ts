import { describe, expect, it, vi } from "vitest";
import type { MenuItem } from "../panel/menuItems";
import { personMenuItems, type PersonMenu } from "./personMenu";

type View = NonNullable<PersonMenu["view"]>;
type Ask = NonNullable<PersonMenu["ask"]>;
type Member = NonNullable<PersonMenu["member"]>;

// Disabled ones in brackets.
const labels = (items: MenuItem[]) => items.map(({ label, disabled }) => (disabled ? `(${label})` : label));
const find = (items: MenuItem[], label: string) => items.find((item) => item.label === label)!;
const pick = (items: MenuItem[], label: string) => find(items, label).onSelect!();

const view = (over: Partial<View> = {}): View => ({ on: true, hiddenForAll: false, onToggle: vi.fn(), only: { on: false, onPick: vi.fn() }, onGo: vi.fn(), ...over });
const ask = (over: Partial<Ask> = {}): Ask => ({ presenting: false, onLook: vi.fn(), onOpen: vi.fn(), onEdit: null, ...over });
const member = (over: Partial<Member> = {}): Member => ({ name: "Ben Okafor", canEdit: true, onRole: vi.fn(), onTakeOut: vi.fn(), ...over });
const menu = (over: Partial<PersonMenu> = {}) => personMenuItems({ view: view(), onMessage: vi.fn(), ask: null, member: null, ...over });

const BOX = ["Hide where they're looking", "Only show theirs", "Go to where they're looking"];

describe("personMenuItems", () => {
	it("gives the host everything, in order", () => {
		expect(labels(menu({ ask: ask(), member: member() }))).toEqual([...BOX, "Message", "Ask them to…", "Change to view only", "Take out of the session"]);
		expect(labels(menu({ ask: ask(), member: member({ canEdit: false }) }))).toContain("Let them edit");
	});

	it("leaves the host's items out for anyone else", () => {
		expect(labels(menu())).toEqual([...BOX, "Message"]);
	});

	it("shows a box that's off, or everyone's when theirs is the only one", () => {
		expect(labels(menu({ view: view({ on: false }) }))[0]).toBe("Show where they're looking");
		expect(labels(menu({ view: view({ only: { on: true, onPick: vi.fn() } }) }))[1]).toBe("Show everyone's");
	});

	it("has no Only show theirs with nobody else there", () => {
		expect(labels(menu({ view: view({ only: null }) }))).toEqual([BOX[0], BOX[2], "Message"]);
	});

	it("leaves out hiding their box where a click does it", () => {
		expect(labels(menu({ view: view({ onToggle: null }) }))).toEqual([BOX[1], BOX[2], "Message"]);
	});

	it("greys out the boxes and going there in Follow and Present", () => {
		const hidden = ["(Show where they're looking)", "(Only show theirs)", "(Go to where they're looking)", "Message"];
		expect(labels(menu({ view: view({ hiddenForAll: true }) }))).toEqual(hidden);
		expect(labels(menu({ view: view({ hiddenForAll: true, on: false, only: { on: true, onPick: vi.fn() } }) }))).toEqual(hidden);
	});

	it("can't go to someone who hasn't said where they are", () => {
		expect(labels(menu({ view: view({ onGo: null }) }))[2]).toBe("(Go to where they're looking)");
	});

	it("only has what doesn't need them here for someone who's away", () => {
		expect(labels(menu({ view: null, member: member() }))).toEqual(["Message", "Change to view only", "Take out of the session"]);
		expect(labels(menu({ view: null }))).toEqual(["Message"]);
		expect(menu({ view: null, onMessage: null })).toEqual([]);
	});

	it("can ask a guest to edit, but not message, change or take them out", () => {
		const onEdit = vi.fn();
		const items = menu({ onMessage: null, ask: ask({ onEdit }) });
		expect(labels(items)).toEqual([...BOX, "Ask them to…", "Ask to edit"]);
		pick(items, "Ask to edit");
		expect(onEdit).toHaveBeenCalledOnce();
	});

	it("asks them to look, or to open a tab", () => {
		const asks = ask();
		const { items } = find(menu({ ask: asks }), "Ask them to…");
		expect(labels(items!)).toEqual(["Look here", "Open Annotations", "Open Cell Count", "Open Navigation", "Open Ruler", "Open Adjustments"]);
		pick(items!, "Look here");
		expect(asks.onLook).toHaveBeenCalledOnce();
		pick(items!, "Open Navigation");
		expect(asks.onOpen).toHaveBeenCalledWith("rotate");
	});

	it("can't ask them to look while presenting, as they're already there", () => {
		expect(labels(find(menu({ ask: ask({ presenting: true }) }), "Ask them to…").items!).slice(0, 2)).toEqual(["(Look here)", "Open Annotations"]);
	});

	it("changes what they can do", () => {
		const editor = member();
		pick(menu({ member: editor }), "Change to view only");
		expect(editor.onRole).toHaveBeenCalledWith("viewer");
		const viewer = member({ canEdit: false });
		pick(menu({ member: viewer }), "Let them edit");
		expect(viewer.onRole).toHaveBeenCalledWith("editor");
	});

	it("takes two clicks to take someone out", () => {
		const them = member();
		const takeOut = find(menu({ member: them }), "Take out of the session");
		expect(takeOut.onSelect).toBeUndefined();
		expect(takeOut.items?.map((item) => item.label)).toEqual([
			"Take out Ben Okafor - the link still lets them back in",
			"Take out Ben Okafor and stop the link",
		]);
		takeOut.items![0].onSelect!();
		expect(them.onTakeOut).toHaveBeenLastCalledWith(false);
		takeOut.items![1].onSelect!();
		expect(them.onTakeOut).toHaveBeenLastCalledWith(true);
	});

	it("runs the rest", () => {
		const theirs = view();
		const onMessage = vi.fn();
		const items = menu({ view: theirs, onMessage });
		for (const label of [...BOX, "Message"]) pick(items, label);
		for (const run of [theirs.onToggle, theirs.only!.onPick, theirs.onGo, onMessage]) expect(run).toHaveBeenCalledOnce();
	});
});
