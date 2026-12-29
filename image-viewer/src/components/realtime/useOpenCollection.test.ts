import { expect, it, vi } from "vitest";
import type { AnnotationOp } from "./realtime";
import { onlyWhileOpen } from "./useOpenCollection";

it("tells the room only while it's the same collection that's open", () => {
	const op: AnnotationOp = { kind: "create", entity: "annotation", id: "a", data: {} };
	const send = vi.fn();
	let open: string | null = "session-a";
	// Kept from when Undo came up, in session A.
	const tell = onlyWhileOpen(() => open, "session-a", send);
	tell(op);
	expect(send).toHaveBeenCalledTimes(1);

	open = "session-b";
	tell(op);
	open = null;
	tell(op);
	expect(send).toHaveBeenCalledTimes(1);

	open = "session-a";
	tell(op);
	expect(send).toHaveBeenCalledTimes(2);
});
