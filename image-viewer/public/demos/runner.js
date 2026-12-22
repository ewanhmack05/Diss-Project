// Runs the design demos. A demo is a <template id="view"> and a class whose
// renderVals() gives the values its {{names}} stand for. Inside it,
// <template data-if="name"> shows or hides, and
// <template data-for="names" data-as="name"> repeats.
const root = document.documentElement;
const theme = new URLSearchParams(location.search).get("theme");

// They're drawn at one width, so they shrink to fit whatever they're shown in.
function fit() {
	root.style.zoom = Math.min(1, window.innerWidth / Number(root.dataset.width));
}
fit();
addEventListener("resize", fit);

const HOLE = /\{\{\s*([\w$.]+)\s*\}\}/g;
const ONLY_HOLE = /^\s*\{\{\s*([\w$.]+)\s*\}\}\s*$/;

function valueOf(path, scope) {
	if (path === "true") return true;
	if (path === "false") return false;
	return path.split(".").reduce((value, key) => value?.[key], scope);
}

const asText = (value) => (value === null || value === undefined || typeof value === "boolean" ? "" : String(value));
const fill = (text, scope) => text.replace(HOLE, (_, path) => asText(valueOf(path, scope)));

// The value itself when a hole is all there is, so a handler stays a function.
function read(text, scope) {
	const only = text.match(ONLY_HOLE);
	return only ? valueOf(only[1], scope) : fill(text, scope);
}

function handlerName(attribute, tag) {
	if (attribute === "ondoubleclick") return "ondblclick";
	// The demos count on onChange running at every keystroke, as it does in React.
	if (attribute === "onchange" && (tag === "input" || tag === "textarea")) return "oninput";
	return attribute;
}

function setAttribute(element, name, value) {
	const aria = name.startsWith("aria-");
	if (value === true) element.setAttribute(name, aria ? "true" : "");
	else if (value === false && aria) element.setAttribute(name, "false");
	else if (value !== false && value !== null && value !== undefined) element.setAttribute(name, value);
}

function build(source, scope) {
	return [...source.childNodes].flatMap((node) => {
		if (node.nodeType === Node.TEXT_NODE) return [document.createTextNode(fill(node.data, scope))];
		if (node.nodeType !== Node.ELEMENT_NODE) return [];
		// Inside an <svg> a template is an ordinary element, with no content of its own.
		const inside = node.content ?? node;
		const { if: shown, for: list, as } = node.dataset;
		// A comment holds its place, so what's after it still matches up.
		if (shown) return valueOf(shown, scope) ? build(inside, scope) : [document.createComment("")];
		if (list) return (valueOf(list, scope) ?? []).flatMap((item, $index) => build(inside, { ...scope, [as]: item, $index }));

		const element = document.createElementNS(node.namespaceURI, node.localName);
		element.live = {};
		for (const { name, value } of node.attributes) {
			const now = read(value, scope);
			if (name.startsWith("on")) element.live[handlerName(name, node.localName)] = now ?? null;
			else if (name === "checked" && value.includes("{{")) element.live.checked = Boolean(now);
			else if (name === "value" && value.includes("{{") && node.localName !== "option") element.live.value = asText(now);
			else setAttribute(element, name, now);
		}
		element.append(...build(node, scope));
		return [element];
	});
}

// Handlers, and what a field holds.
function setLive(element, live) {
	for (const name of Object.keys(element.live)) if (name.startsWith("on") && !(name in live)) element[name] = null;
	// Only when it's different, so the cursor stays where it is.
	for (const [name, value] of Object.entries(live)) if (element[name] !== value) element[name] = value;
	element.live = live;
}

function start(node) {
	if (node.nodeType !== Node.ELEMENT_NODE) return;
	node.childNodes.forEach(start);
	setLive(node, node.live);
}

// Changes what's there to match rather than replacing it, so focus, scrolling
// and a drag part way through all carry on.
function match(parent, next) {
	next.forEach((node, index) => {
		const old = parent.childNodes[index];
		if (old?.nodeName !== node.nodeName) {
			if (old) old.replaceWith(node);
			else parent.append(node);
			start(node);
		} else if (node.nodeType !== Node.ELEMENT_NODE) {
			if (old.data !== node.data) old.data = node.data;
		} else {
			for (const { name } of [...old.attributes]) if (!node.hasAttribute(name)) old.removeAttribute(name);
			for (const { name, value } of node.attributes) if (old.getAttribute(name) !== value) old.setAttribute(name, value);
			match(old, [...node.childNodes]);
			setLive(old, node.live);
		}
	});
	while (parent.childNodes.length > next.length) parent.lastChild.remove();
}

class Demo {
	state = {};
	props = { theme };

	setState(change) {
		this.state = { ...this.state, ...(typeof change === "function" ? change(this.state) : change) };
		if (this.waiting) return;
		this.waiting = true;
		queueMicrotask(() => {
			this.waiting = false;
			this.draw();
		});
	}

	draw() {
		match(this.stage, build(this.view, this.renderVals()));
	}
}

function run(Component) {
	const demo = new Component();
	demo.view = document.getElementById("view").content;
	demo.stage = document.createElement("div");
	document.body.append(demo.stage);
	demo.draw();
}
window.Demo = Demo;
window.run = run;
