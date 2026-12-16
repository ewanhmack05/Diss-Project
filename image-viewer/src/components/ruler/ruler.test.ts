import { describe, expect, it } from "vitest";
import {
	pixelDistance,
	physicalDistanceMicrons,
	formatDistanceMicrons,
	formatDistancePixels,
	formatAreaMicrons,
	addToHistory,
	measurementLabel,
	HISTORY_LIMIT,
	type Measurement,
} from "./ruler";

describe("pixelDistance", () => {
	it("computes a 3-4-5 triangle", () => {
		expect(pixelDistance(3, 4)).toBe(5);
	});

	it("is zero for no movement", () => {
		expect(pixelDistance(0, 0)).toBe(0);
	});

	it("handles a purely horizontal drag", () => {
		expect(pixelDistance(12, 0)).toBe(12);
	});
});

describe("physicalDistanceMicrons", () => {
	it("scales a horizontal drag by mppX", () => {
		expect(physicalDistanceMicrons(10, 0, 0.5, 0.5)).toBe(5);
	});

	it("scales a vertical drag by mppY", () => {
		expect(physicalDistanceMicrons(0, 20, 0.25, 0.25)).toBe(5);
	});

	it("combines both axes independently for non-square pixels", () => {
		// dx*mppX = 3, dy*mppY = 4 -> 3-4-5 triangle
		expect(physicalDistanceMicrons(6, 16, 0.5, 0.25)).toBe(5);
	});
});

describe("formatAreaMicrons", () => {
	it("changes to mm² at a square millimetre", () => {
		expect(formatAreaMicrons(3.456)).toBe("3.5 µm²");
		expect(formatAreaMicrons(999_000)).toBe("999,000 µm²");
		expect(formatAreaMicrons(1_250_000)).toBe("1.3 mm²");
	});
});

describe("formatDistanceMicrons", () => {
	it("shows one decimal place below 10 microns", () => {
		expect(formatDistanceMicrons(3.456)).toBe("3.5 µm");
	});

	it("rounds to a whole number at 10 microns and above", () => {
		expect(formatDistanceMicrons(42.7)).toBe("43 µm");
	});

	it("stays in microns just under the 1mm boundary", () => {
		expect(formatDistanceMicrons(999)).toBe("999 µm");
	});

	it("switches to millimetres at exactly 1000 microns", () => {
		expect(formatDistanceMicrons(1000)).toBe("1 mm");
	});

	it("shows a decimal mm value below 10mm", () => {
		expect(formatDistanceMicrons(2500)).toBe("2.5 mm");
	});

	it("rounds mm to a whole number at 10mm and above", () => {
		expect(formatDistanceMicrons(12345)).toBe("12 mm");
	});
});

describe("formatDistancePixels", () => {
	it("rounds to the nearest whole pixel", () => {
		expect(formatDistancePixels(42.6)).toBe("43 px");
	});

	it("formats zero", () => {
		expect(formatDistancePixels(0)).toBe("0 px");
	});
});

function measured(id: string, realDistanceMicrons: number | null = 100): Measurement {
	return {
		id,
		coordinates: [
			[0, 0],
			[10, 0],
		],
		pixelDistance: 10,
		realDistanceMicrons,
		at: 0,
		slice: null,
	};
}

describe("addToHistory", () => {
	it("puts the newest first", () => {
		const history = addToHistory([measured("a")], measured("b"));
		expect(history.map((m) => m.id)).toEqual(["b", "a"]);
	});

	it("drops the oldest past the limit", () => {
		let history: Measurement[] = [];
		for (let i = 0; i <= HISTORY_LIMIT; i++) history = addToHistory(history, measured(String(i)));
		expect(history).toHaveLength(HISTORY_LIMIT);
		expect(history[0].id).toBe(String(HISTORY_LIMIT));
		expect(history.some((m) => m.id === "0")).toBe(false);
	});
});

describe("measurementLabel", () => {
	it("uses microns when the slide has a pixel size", () => {
		expect(measurementLabel(measured("a", 412))).toBe("412 µm");
	});

	it("falls back to pixels when it doesn't", () => {
		expect(measurementLabel(measured("a", null))).toBe("10 px");
	});
});
