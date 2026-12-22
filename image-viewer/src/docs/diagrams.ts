let drawn = 0;

// Draws a page's Mermaid blocks in the theme's colours. Mermaid is big, so it
// only loads for a page that has one. One it can't draw stays as its text.
async function drawDiagrams(article: HTMLElement, dark: boolean, signal: AbortSignal): Promise<void> {
	const blocks = [...article.querySelectorAll<HTMLElement>(".docs-diagram")];
	if (blocks.length === 0) return;
	const { default: mermaid } = await import("mermaid");
	if (signal.aborted) return;
	const colours = getComputedStyle(document.documentElement);
	const colour = (name: string) => colours.getPropertyValue(name).trim();
	mermaid.initialize({
		startOnLoad: false,
		securityLevel: "strict",
		suppressErrorRendering: true,
		theme: "base",
		themeVariables: {
			darkMode: dark,
			fontFamily: colour("--sans"),
			background: colour("--panel-bg"),
			primaryColor: colour("--panel-raised"),
			primaryTextColor: colour("--panel-text"),
			primaryBorderColor: colour("--panel-accent"),
			lineColor: colour("--panel-text-2"),
			secondaryColor: colour("--panel-hover"),
			tertiaryColor: colour("--panel-bg"),
		},
	});
	for (const block of blocks) {
		block.dataset.source ??= block.textContent ?? "";
		try {
			const { svg } = await mermaid.render(`docs-diagram-${++drawn}`, block.dataset.source);
			if (signal.aborted) return;
			block.innerHTML = svg;
			block.classList.add("drawn");
		} catch (error) {
			console.warn("Couldn't draw a diagram", error);
		}
	}
}

export { drawDiagrams };
