import Icon from "../../../icons/Icon";
import arrowSvg from "../../../icons/arrow-right.svg?raw";
import { useRightClickMenu } from "../../panel/RightClickMenu";
import { useCopyText } from "../../panel/useCopyText";
import { valueMenuItems, type ChangeLine, type Shown } from "./changes";
import { censorText } from "../../../textFilter";

function Value({ shown }: { shown: Shown }) {
	const copyText = useCopyText();
	const text = censorText(shown.text);
	const { onContextMenu, popup } = useRightClickMenu("Options for this value", valueMenuItems(shown, copyText));
	return (
		<>
			<span className={`history-change-value${shown.empty ? " empty" : ""}`} title={text} onContextMenu={onContextMenu}>
				{shown.colour && <span className="history-swatch" style={{ background: shown.colour }} />}
				{text}
			</span>
			{popup}
		</>
	);
}

// A field's values, from and to. Without from, it's only what it will be -
// for something coming back that isn't there to change from.
function ChangeValues({ line, toOnly = false }: { line: ChangeLine; toOnly?: boolean }) {
	return (
		<div className="history-change-values" data-kind={line.kind}>
			{!toOnly && (
				<>
					<span className="history-change-froms">
						{line.from.map((from, j) => (
							<Value key={j} shown={from} />
						))}
					</span>
					<Icon svg={arrowSvg} size={12} className="history-change-arrow" />
				</>
			)}
			<Value shown={line.to} />
		</div>
	);
}

// One field a change changed, as a list item. rows is which rows, when the
// list doesn't say so once at the top.
function ChangeLineItem({ line, rows, toOnly }: { line: ChangeLine; rows?: string; toOnly?: boolean }) {
	return (
		<li className="history-change">
			<div className="history-change-head">
				<span className="history-change-field">{line.field}</span>
				{rows && <span className="pn-meta history-change-rows">{censorText(rows)}</span>}
			</div>
			<ChangeValues line={line} toOnly={toOnly} />
		</li>
	);
}

export default ChangeLineItem;
