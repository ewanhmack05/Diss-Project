import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BaseObject from "ol/Object";
import type OlMap from "ol/Map";
import View from "ol/View";
import {
	applyOp,
	followSlice,
	followView,
	followedCut,
	hostDepth,
	lookIn3d,
	inThreeD,
	sliceNote,
	leaderOf,
	panelChanges,
	tabChanges,
	sameView,
	debounce,
	docStateFromWire,
	fromBase64,
	throttle,
	toBase64,
	viewportDisplay,
	viewportsHidden,
	viewportShown,
	pickedBoxes,
	viewportFrom,
	viewportRing,
	watchView,
	type Participant,
	rollbackOp,
	isRollbackOp,
} from "./realtime";

describe("rollbackOp", () => {
	it("is a collection nudge that says the whole thing wants loading again", () => {
		const op = rollbackOp("c1");
		expect(op).toEqual({ kind: "update", entity: "collection", id: "c1", data: { rolledBack: true } });
		expect(isRollbackOp(op)).toBe(true);
	});

	it("is not any other nudge, or a change to a row", () => {
		expect(isRollbackOp({ kind: "update", entity: "collection", id: "c1" })).toBe(false);
		expect(isRollbackOp({ kind: "update", entity: "annotation", id: "a1", data: { rolledBack: true } })).toBe(false);
	});
});

describe("applyOp", () => {
	const items = [
		{ id: "a", label: "one" },
		{ id: "b", label: "two" },
	];

	it("appends a create", () => {
		const result = applyOp(items, { kind: "create", entity: "annotation", id: "c", data: { id: "c", label: "three" } });
		expect(result.map((i) => i.id)).toEqual(["a", "b", "c"]);
	});

	it("ignores a create for an id that is already there", () => {
		const result = applyOp(items, { kind: "create", entity: "annotation", id: "a", data: { id: "a", label: "dupe" } });
		expect(result).toBe(items);
	});

	it("merges an update into just that item", () => {
		const result = applyOp(items, { kind: "update", entity: "annotation", id: "b", data: { label: "changed" } });
		expect(result).toEqual([
			{ id: "a", label: "one" },
			{ id: "b", label: "changed" },
		]);
	});

	it("removes a delete", () => {
		const result = applyOp(items, { kind: "delete", entity: "annotation", id: "a" });
		expect(result).toEqual([{ id: "b", label: "two" }]);
	});

	it("leaves the list alone for an update to an unknown id", () => {
		const result = applyOp(items, { kind: "update", entity: "annotation", id: "zzz", data: { label: "x" } });
		expect(result).toEqual(items);
	});
});

describe("viewportFrom", () => {
	it("builds the unrotated box from centre, resolution and screen size", () => {
		const viewport = viewportFrom([100, -50], 2, 0.3, [200, 100]);
		expect(viewport.extent).toEqual([-100, -150, 300, 50]);
		expect(viewport.rotation).toBe(0.3);
	});
});

describe("viewportRing", () => {
	it("is just the extent corners when not rotated, starting top-left", () => {
		const ring = viewportRing(viewportFrom([0, 0], 1, 0, [20, 10]));
		expect(ring).toEqual([
			[-10, 5],
			[10, 5],
			[10, -5],
			[-10, -5],
			[-10, 5],
		]);
	});

	it("turns the box round its centre", () => {
		const ring = viewportRing(viewportFrom([5, 5], 1, Math.PI / 2, [20, 10]));
		// A quarter turn swaps width and height round the centre.
		const [topLeft] = ring;
		expect(topLeft[0]).toBeCloseTo(0);
		expect(topLeft[1]).toBeCloseTo(-5);
		const xs = ring.map(([x]) => x);
		const ys = ring.map(([, y]) => y);
		expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(10);
		expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(20);
	});

	it("closes the ring", () => {
		const ring = viewportRing(viewportFrom([3, 4], 2, 1, [10, 10]));
		expect(ring[ring.length - 1]).toEqual(ring[0]);
	});
});

describe("throttle", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("calls straight away the first time", () => {
		const fn = vi.fn();
		const throttled = throttle(fn, 100);
		throttled(1);
		expect(fn).toHaveBeenCalledWith(1);
	});

	it("squashes a burst down to one trailing call with the latest args", () => {
		const fn = vi.fn();
		const throttled = throttle(fn, 100);
		throttled(1);
		throttled(2);
		throttled(3);
		expect(fn).toHaveBeenCalledTimes(1);
		vi.advanceTimersByTime(100);
		expect(fn).toHaveBeenCalledTimes(2);
		expect(fn).toHaveBeenLastCalledWith(3);
	});

	it("does nothing after cancel", () => {
		const fn = vi.fn();
		const throttled = throttle(fn, 100);
		throttled(1);
		throttled(2);
		throttled.cancel();
		vi.advanceTimersByTime(200);
		expect(fn).toHaveBeenCalledTimes(1);
	});
});

describe("watchView", () => {
	const setup = () => {
		const view = new View({ center: [0, 0], resolution: 1 });
		// A real Map needs a DOM; it only uses Object's property events here.
		const map = new BaseObject() as unknown as OlMap;
		const onMove = vi.fn();
		const stop = watchView(view, map, onMove);
		return { view, map, onMove, stop };
	};

	it("fires on every step of a drag, not just when it ends", () => {
		const { view, onMove } = setup();
		view.beginInteraction();
		onMove.mockClear();
		view.setCenter([10, 0]);
		view.setCenter([20, 0]);
		view.setCenter([30, 0]);
		expect(onMove).toHaveBeenCalledTimes(3);
		view.endInteraction();
	});

	it("fires on zoom, rotate and resize", () => {
		const { view, map, onMove } = setup();
		view.setResolution(4);
		view.setRotation(1);
		map.set("size", [100, 100]);
		expect(onMove).toHaveBeenCalledTimes(3);
	});

	it("stops firing once unsubscribed", () => {
		const { view, map, onMove, stop } = setup();
		stop();
		view.setCenter([5, 5]);
		view.setResolution(2);
		view.setRotation(0.5);
		map.set("size", [10, 10]);
		expect(onMove).not.toHaveBeenCalled();
	});
});

describe("base64", () => {
	it("round-trips every byte value", () => {
		const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
		expect(fromBase64(toBase64(bytes))).toEqual(bytes);
	});

	it("matches what .NET sends for a byte[]", () => {
		// Convert.ToBase64String(new byte[] { 1, 2, 250 })
		expect(toBase64(Uint8Array.from([1, 2, 250]))).toBe("AQL6");
	});
});

describe("docStateFromWire", () => {
	it("is null when nobody who can edit has it open", () => {
		expect(docStateFromWire(null)).toBeNull();
	});

	it("decodes the updates and keeps the rest", () => {
		const state = docStateFromWire({
			docId: "annotation:1",
			instanceId: "i",
			seeded: false,
			updates: ["AQL6"],
			editors: ["c1", "c2"],
		});
		expect(state).toEqual({ instanceId: "i", seeded: false, updates: [Uint8Array.from([1, 2, 250])], editors: ["c1", "c2"] });
	});
});

describe("debounce", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it("runs once after calls stop, with the last args", () => {
		const fn = vi.fn();
		const debounced = debounce(fn, 100);
		debounced(1);
		vi.advanceTimersByTime(60);
		debounced(2);
		vi.advanceTimersByTime(60);
		expect(fn).not.toHaveBeenCalled();
		vi.advanceTimersByTime(40);
		expect(fn).toHaveBeenCalledExactlyOnceWith(2);
	});

	it("flush runs a waiting call now, and only once", () => {
		const fn = vi.fn();
		const debounced = debounce(fn, 100);
		debounced("x");
		debounced.flush();
		expect(fn).toHaveBeenCalledExactlyOnceWith("x");
		vi.advanceTimersByTime(200);
		debounced.flush();
		expect(fn).toHaveBeenCalledTimes(1);
	});

	it("cancel drops a waiting call", () => {
		const fn = vi.fn();
		const debounced = debounce(fn, 100);
		debounced();
		debounced.cancel();
		debounced.flush();
		vi.advanceTimersByTime(200);
		expect(fn).not.toHaveBeenCalled();
	});
});

describe("throttle flush", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it("sends the waiting call straight away", () => {
		const fn = vi.fn();
		const throttled = throttle(fn, 100);
		throttled("a");
		throttled("b");
		throttled.flush();
		expect(fn.mock.calls).toEqual([["a"], ["b"]]);
		vi.advanceTimersByTime(200);
		expect(fn).toHaveBeenCalledTimes(2);
	});
});

describe("following the host", () => {
	const someone = (overrides: Partial<Participant>): Participant => ({
		connectionId: "c",
		roomId: "r",
		userId: "u",
		displayName: "Someone",
		colour: "#000",
		joined: "2026-10-07T00:00:00Z",
		host: false,
		canEdit: true,
		viewport: null,
		sketches: null,
		screen: null,
		...overrides,
	});
	const hostView = {
		center: [500, 500] as [number, number],
		resolution: 2,
		rotation: 0.5,
		extent: [0, 100, 1000, 900] as [number, number, number, number],
	};

	it("follows the host once they have said where they are", () => {
		const host = someone({ connectionId: "h", host: true, viewport: hostView });
		expect(leaderOf([someone({}), someone({ host: true })])).toBeNull();
		expect(leaderOf([someone({}), host])).toBe(host);
	});

	it("fits the host view onto a different screen", () => {
		// Host sees 1000 x 800 map units. A 500 x 800 screen needs 2 per pixel
		// to fit the width, a 2000 x 400 one needs 2 to fit the height.
		expect(followView(hostView, [500, 800])).toEqual({ center: [500, 500], resolution: 2, rotation: 0.5 });
		expect(followView(hostView, [2000, 400]).resolution).toBe(2);
		expect(followView(hostView, [2000, 1600]).resolution).toBe(0.5);
	});

	it("treats the same place as not having moved", () => {
		const at = { center: [100, 100] as [number, number], resolution: 4, rotation: -0.5 };
		expect(sameView({ ...at, rotation: -0.5 + 2 * Math.PI }, at)).toBe(true);
		expect(sameView({ ...at, center: [101, 100] }, at)).toBe(true);
		expect(sameView({ ...at, center: [110, 100] }, at)).toBe(false);
		expect(sameView({ ...at, resolution: 5 }, at)).toBe(false);
		expect(sameView({ ...at, rotation: 0 }, at)).toBe(false);
	});

	it("copies panel changes, but never the RealTime panel", () => {
		expect(panelChanges([], ["ruler", "realtime"])).toEqual({ open: ["ruler"], close: [] });
		expect(panelChanges(["ruler", "annotations"], ["annotations", "cellcount"])).toEqual({
			open: ["cellcount"],
			close: ["ruler"],
		});
		expect(panelChanges(["realtime"], [])).toEqual({ open: [], close: [] });
	});
});

describe("tabChanges", () => {
	it("gives the tabs the host has moved to, but never the RealTime panel", () => {
		expect(tabChanges({}, { annotations: "saved" })).toEqual([["annotations", "saved"]]);
		expect(tabChanges({ annotations: "saved", cellcount: "new" }, { annotations: "saved", cellcount: "saved" })).toEqual([["cellcount", "saved"]]);
		expect(tabChanges({}, { realtime: "x" })).toEqual([]);
	});
});

describe("viewport boxes", () => {
	const view = { center: [0, 0] as [number, number], resolution: 1, rotation: 0, extent: [0, 0, 10, 10] as [number, number, number, number] };
	const person = (userId: string, viewport: typeof view | null = view): Participant => ({
		connectionId: `c-${userId}`,
		roomId: "r",
		userId,
		displayName: userId,
		colour: "#000",
		joined: "2026-10-19T00:00:00Z",
		host: false,
		canEdit: true,
		viewport,
		sketches: null,
		screen: null,
	});
	const others = [person("amy"), person("ben"), person("cal")];

	it("has everyone's box on in a small session and off in a large one", () => {
		expect(viewportShown("amy", {}, false)).toBe(true);
		expect(viewportShown("amy", {}, true)).toBe(false);
	});

	it("reads back what was picked, and nothing from a broken save", () => {
		expect(pickedBoxes(JSON.stringify({ amy: false, ben: true }))).toEqual({ amy: false, ben: true });
		expect(pickedBoxes(JSON.stringify({ amy: false, ben: "yes", cal: null }))).toEqual({ amy: false });
		expect(pickedBoxes(null)).toEqual({});
		expect(pickedBoxes("")).toEqual({});
		expect(pickedBoxes("{not json")).toEqual({});
		expect(pickedBoxes("[true]")).toEqual({});
		expect(pickedBoxes("true")).toEqual({});
	});

	it("goes by what you picked over the default, either way", () => {
		expect(viewportShown("amy", { amy: false }, false)).toBe(false);
		expect(viewportShown("amy", { amy: true }, true)).toBe(true);
	});

	it("draws the boxes that are on, and leaves out the ones that are off", () => {
		expect(viewportDisplay("amy", null, {}, false, others)).toBe("normal");
		expect(viewportDisplay("amy", null, {}, true, others)).toBe("hidden");
		expect(viewportDisplay("amy", null, { amy: false }, false, others)).toBe("hidden");
	});

	it("picks out the one pointed at, even if it is off, and fades only the others that are on", () => {
		const shown = { ben: false, cal: false };
		expect(viewportDisplay("ben", "ben", shown, false, others)).toBe("pointed");
		expect(viewportDisplay("amy", "ben", shown, false, others)).toBe("faded");
		expect(viewportDisplay("cal", "ben", shown, false, others)).toBe("hidden");
		// A large session - all off, but pointing still shows that one.
		expect(viewportDisplay("ben", "ben", {}, true, others)).toBe("pointed");
		expect(viewportDisplay("amy", "ben", {}, true, others)).toBe("hidden");
	});

	it("changes nothing when the one pointed at has gone - their chip can't say it's no longer hovered", () => {
		expect(viewportDisplay("amy", "dan", {}, false, others)).toBe("normal");
	});

	it("changes nothing when the one pointed at hasn't sent a viewport yet", () => {
		expect(viewportDisplay("amy", "eve", {}, false, [...others, person("eve", null)])).toBe("normal");
	});
});

describe("viewportsHidden", () => {
	it("hides them from whoever is following or being presented to", () => {
		expect(viewportsHidden("follow", false, true)).toBe(true);
		expect(viewportsHidden("present", false, true)).toBe(true);
	});

	it("hides them from the host leading, who follows nobody", () => {
		expect(viewportsHidden("follow", true, false)).toBe(true);
		expect(viewportsHidden("present", true, false)).toBe(true);
	});

	it("shows them when everyone moves on their own", () => {
		expect(viewportsHidden("free", false, false)).toBe(false);
		expect(viewportsHidden("free", true, false)).toBe(false);
	});

	it("shows them again once you break away, or the host has gone", () => {
		expect(viewportsHidden("follow", false, false)).toBe(false);
		expect(viewportsHidden("present", false, false)).toBe(false);
	});
});

describe("followSlice", () => {
	it("goes to the host's slice when following starts", () => {
		expect(followSlice(9, 2, null, false)).toBe("go");
	});

	it("goes with the host when they step", () => {
		expect(followSlice(10, 9, 9, false)).toBe("go");
	});

	it("stays when you're already there, or the host's on a flat slide", () => {
		expect(followSlice(4, 4, null, false)).toBe("stay");
		expect(followSlice(null, 4, 3, false)).toBe("stay");
		expect(followSlice(undefined, 4, 3, true)).toBe("stay");
	});

	it("breaks Follow when you step yourself", () => {
		expect(followSlice(9, 8, 9, false)).toBe("break");
	});

	it("puts you back in Present when you step yourself", () => {
		expect(followSlice(9, 8, 9, true)).toBe("go");
	});

	// The map's effect: asked on every change of either slice, remembering
	// the host's, and going or breaking as told. Settles without looping.
	function run(steps: { host?: number | null; mine?: number }[], locked: boolean) {
		let host: number | null = null;
		let mine = 0;
		let before: number | null = null;
		let broke = false;
		const ask = () => {
			for (let guard = 0; guard < 5; guard++) {
				const action = followSlice(host, mine, before, locked);
				before = host;
				if (action === "go") mine = host!;
				else if (action === "break") {
					// Breaking away stops following, so the host's slice stops
					// coming through (leaderSlice is null in the map).
					broke = true;
					host = null;
				} else return;
			}
			throw new Error("didn't settle");
		};
		for (const step of steps) {
			if (step.host !== undefined && !broke) host = step.host;
			if (step.mine !== undefined) mine = step.mine;
			ask();
		}
		return { mine, broke };
	}

	it("keeps a follower with the host through several steps", () => {
		expect(run([{ host: 3 }, { host: 4 }, { host: 7 }, { host: 6 }], false)).toEqual({ mine: 6, broke: false });
	});

	it("leaves a follower where they stepped to, once they break away", () => {
		expect(run([{ host: 3 }, { mine: 5 }, { host: 8 }], false)).toEqual({ mine: 5, broke: true });
	});

	it("holds a presented-to viewer on the host's slice", () => {
		expect(run([{ host: 3 }, { mine: 5 }, { mine: 1 }], true)).toEqual({ mine: 3, broke: false });
	});
});

describe("sliceNote", () => {
	it("says the slice, from 1, when they're on another", () => {
		expect(sliceNote(8, 2, true)).toBe("slice 9");
	});

	it("says nothing on the same slice, a flat slide, or with no slice sent", () => {
		expect(sliceNote(2, 2, true)).toBeNull();
		expect(sliceNote(8, 2, false)).toBeNull();
		expect(sliceNote(null, 2, true)).toBeNull();
		expect(sliceNote(undefined, 2, true)).toBeNull();
	});

	it("tells slice 1 from no slice", () => {
		expect(sliceNote(0, 3, true)).toBe("slice 1");
	});
});

const depthScreen = (view: "2d" | "3d") => ({
	view,
	settings: {
		cut: "x" as const,
		cutPosition: 0.3,
		opacity: 0.6,
		stretch: 2,
		trueDepth: false,
		spacing: 1,
		firstSlice: 2,
		lastSlice: 9,
		guides: false,
	},
});

const screenWith = (depth: ReturnType<typeof depthScreen> | null | undefined) => ({
	panels: [],
	tabs: {},
	adjustments: null,
	viewedCellCountId: null,
	viewedAnnotationId: null,
	editingAnnotationId: null,
	editingCellCountId: null,
	...(depth === undefined ? {} : { depth }),
});

describe("inThreeD", () => {
	it("is whether their screen says 3D", () => {
		expect(inThreeD({ screen: screenWith(depthScreen("3d")) })).toBe(true);
		expect(inThreeD({ screen: screenWith(depthScreen("2d")) })).toBe(false);
	});

	it("is no for a flat slide, an older viewer, or no screen yet", () => {
		expect(inThreeD({ screen: screenWith(null) })).toBe(false);
		expect(inThreeD({ screen: screenWith(undefined) })).toBe(false);
		expect(inThreeD({ screen: null })).toBe(false);
	});
});

describe("hostDepth", () => {
	it("is the host's view and block while they present a volume", () => {
		const host = screenWith(depthScreen("3d"));
		expect(hostDepth(host, true, true)).toEqual(depthScreen("3d"));
	});

	it("is nothing outside Present, so Follow doesn't switch you", () => {
		expect(hostDepth(screenWith(depthScreen("3d")), false, true)).toBeNull();
	});

	it("is nothing on a flat slide, even if the host says 3D", () => {
		expect(hostDepth(screenWith(depthScreen("3d")), true, false)).toBeNull();
	});

	it("takes a Z cut from an older viewer as no cut", () => {
		const old = depthScreen("3d");
		const fromOld = { ...old, settings: { ...old.settings, cut: "z" } } as unknown as ReturnType<typeof depthScreen>;
		expect(hostDepth(screenWith(fromOld), true, true)?.settings.cut).toBe("none");
	});

	it("is nothing from a host whose viewer doesn't send it, or with no screen yet", () => {
		expect(hostDepth(screenWith(undefined), true, true)).toBeNull();
		expect(hostDepth(screenWith(null), true, true)).toBeNull();
		expect(hostDepth(null, true, true)).toBeNull();
	});
});

describe("followedCut", () => {
	const leader = screenWith(depthScreen("3d"));

	it("is the host's cut while you follow them on a volume", () => {
		expect(followedCut(leader, "follow", true, true)).toEqual({ cut: "x", cutPosition: 0.3 });
	});

	it("takes a Z cut from an older viewer as no cut", () => {
		const old = depthScreen("3d");
		const fromOld = { ...old, settings: { ...old.settings, cut: "z" } } as unknown as ReturnType<typeof depthScreen>;
		expect(followedCut(screenWith(fromOld), "follow", true, true)).toEqual({ cut: "none", cutPosition: 0.3 });
	});

	it("is nothing once you've broken away, in Free, or in Present (which takes everything)", () => {
		expect(followedCut(leader, "follow", false, true)).toBeNull();
		expect(followedCut(leader, "free", true, true)).toBeNull();
		expect(followedCut(leader, "present", true, true)).toBeNull();
	});

	it("is nothing on a flat slide, or from a host whose viewer doesn't say", () => {
		expect(followedCut(leader, "follow", true, false)).toBeNull();
		expect(followedCut(screenWith(undefined), "follow", true, true)).toBeNull();
		expect(followedCut(null, "follow", true, true)).toBeNull();
	});
});

describe("lookIn3d", () => {
	const camera = { position: [1.6, 0.5, 8] as [number, number, number], target: [0, 0.1, 0] as [number, number, number], fov: 40 };
	const flat = { center: [10, -20] as [number, number], resolution: 2, rotation: 0, extent: [0, -40, 20, 0] as [number, number, number, number] };

	it("takes the camera, the point picked and the slice", () => {
		expect(lookIn3d({ ...flat, z: 4, camera, point: [0.2, -0.1, 0.3] }, true)).toEqual({ camera, point: [0.2, -0.1, 0.3], slice: 4 });
	});

	it("points at the middle of their view when they didn't pick a spot", () => {
		expect(lookIn3d({ ...flat, camera }, true)?.point).toEqual([0, 0.1, 0]);
	});

	it("is nothing for a look from 2D, or on a flat slide", () => {
		expect(lookIn3d({ ...flat, z: 4, camera: null }, true)).toBeNull();
		expect(lookIn3d(flat, true)).toBeNull();
		expect(lookIn3d({ ...flat, camera }, false)).toBeNull();
	});

	it("is nothing when the camera isn't numbers", () => {
		expect(lookIn3d({ camera: { ...camera, position: [1, 2] } }, true)).toBeNull();
		expect(lookIn3d({ camera: { ...camera, target: ["a", 0, 0] } }, true)).toBeNull();
		expect(lookIn3d({ camera: { ...camera, fov: 0 } }, true)).toBeNull();
		expect(lookIn3d(null, true)).toBeNull();
		expect(lookIn3d("look", true)).toBeNull();
	});

	it("ignores a point or slice that doesn't make sense, keeping the rest", () => {
		const look = lookIn3d({ camera, point: [1, Infinity, 0], z: -2 }, true);
		expect(look?.point).toEqual(camera.target);
		expect(look?.slice).toBeNull();
	});
});
