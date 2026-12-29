import { describe, expect, it } from "vitest";
import VectorSource from "ol/source/Vector";
import type { Annotation } from "../../interfaces/Annotation";
import { showAnnotations } from "./annotationFeatures";

const annotation = (id: string, over: Partial<Annotation> = {}): Annotation => ({
	id,
	label: id,
	notes: "",
	colour: "#ff0000",
	shape: "line",
	lineStyle: "solid",
	lineThickness: 2,
	geoJson: '{"type":"Feature","geometry":{"type":"LineString","coordinates":[[0,0],[10,10]]},"properties":null}',
	created: "2026-12-01T00:00:00Z",
	...over,
});

function watched() {
	const source = new VectorSource();
	const seen: string[] = [];
	source.on("addfeature", (e) => void seen.push(`+${e.feature?.getId()}`));
	source.on("removefeature", (e) => void seen.push(`-${e.feature?.getId()}`));
	const take = () => seen.splice(0);
	return { source, take };
}

describe("showAnnotations", () => {
	it("draws the rest when one can't be, and says how many", () => {
		const { source, take } = watched();
		const broken = ["", "nonsense", "{}", '{"type":"Point","coordinates":[0,0]}', '{"type":"LineString","coordinates":[[0,null]]}'];
		const undrawn = showAnnotations(source, [annotation("a"), ...broken.map((geoJson, i) => annotation(`bad${i}`, { geoJson })), annotation("b", { colour: "nope" })]);
		expect(undrawn).toBe(broken.length);
		expect(take()).toEqual(["+a", "+b"]);
	});

	const all = [annotation("a", { groupId: "g" }), annotation("b"), annotation("c", { groupId: "g" })];

	it("only takes off what's hidden, and puts the same shapes back", () => {
		const { source, take } = watched();
		showAnnotations(source, all);
		expect(take()).toEqual(["+a", "+b", "+c"]);
		const a = source.getFeatureById("a");

		showAnnotations(source, [all[1]]);
		expect(take()).toEqual(["-a", "-c"]);

		showAnnotations(source, all);
		expect(take()).toEqual(["+a", "+c"]);
		expect(source.getFeatureById("a")).toBe(a);
	});

	it("does nothing when nothing's different", () => {
		const { source, take } = watched();
		showAnnotations(source, all);
		take();
		showAnnotations(source, [...all]);
		expect(take()).toEqual([]);
	});

	it("swaps only the one that was edited or moved to another group", () => {
		const { source, take } = watched();
		showAnnotations(source, all);
		take();
		showAnnotations(source, [all[0], { ...all[1], colour: "#00ff00", groupId: "g" }, all[2]]);
		expect(take()).toEqual(["-b", "+b"]);
		expect(source.getFeatureById("b")?.getProperties()).toMatchObject({ strokeColour: "#00ff00", groupId: "g" });
	});

	it("goes back to the saved colour after one was only tried out", () => {
		const { source } = watched();
		showAnnotations(source, all);
		source.getFeatureById("b")?.set("colour", "#0000ff");
		showAnnotations(source, [...all]);
		expect(source.getFeatureById("b")?.get("colour")).toBe("#ff0000");
	});

	it("leaves nothing behind from another collection, or when everything's hidden", () => {
		const { source } = watched();
		showAnnotations(source, all);
		showAnnotations(source, [annotation("z")]);
		expect(source.getFeatures().map((f) => f.getId())).toEqual(["z"]);
		showAnnotations(source, []);
		expect(source.getFeatures()).toEqual([]);
	});
});
