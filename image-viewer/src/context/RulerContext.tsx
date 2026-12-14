import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { addToHistory, type Measurement } from "../components/ruler/ruler";

interface RulerContextValue {
	// Newest first, this slide only.
	history: Measurement[];
	// The one drawn on the map, if any.
	shown: Measurement | null;
	// A new measurement - goes to the top and is the one shown.
	addMeasurement: (measurement: Measurement) => void;
	// Draws that one on the map again, or takes the line off with null.
	showMeasurement: (id: string | null) => void;
	removeMeasurement: (id: string) => void;
	clearHistory: () => void;
}

const RulerContext = createContext<RulerContextValue | null>(null);

function RulerContextProvider({ children }: { children: ReactNode }) {
	const [history, setHistory] = useState<Measurement[]>([]);
	const [shownId, setShownId] = useState<string | null>(null);

	const addMeasurement = useCallback((measurement: Measurement) => {
		setHistory((list) => addToHistory(list, measurement));
		setShownId(measurement.id);
	}, []);

	const removeMeasurement = useCallback((id: string) => {
		setHistory((list) => list.filter((measurement) => measurement.id !== id));
		setShownId((current) => (current === id ? null : current));
	}, []);

	const clearHistory = useCallback(() => {
		setHistory([]);
		setShownId(null);
	}, []);

	const value = useMemo(
		() => ({
			history,
			shown: history.find((measurement) => measurement.id === shownId) ?? null,
			addMeasurement,
			showMeasurement: setShownId,
			removeMeasurement,
			clearHistory,
		}),
		[history, shownId, addMeasurement, removeMeasurement, clearHistory],
	);

	return <RulerContext.Provider value={value}>{children}</RulerContext.Provider>;
}

function useRulerContext(): RulerContextValue {
	const context = useContext(RulerContext);
	if (!context) {
		throw new Error("useRulerContext must be used within a RulerContextProvider");
	}
	return context;
}

export { RulerContextProvider, useRulerContext };
