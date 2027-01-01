import {
	DataSet,
	RegExpMatcher,
	TextCensor,
	asteriskCensorStrategy,
	englishDataset,
	englishRecommendedBlacklistMatcherTransformers,
	englishRecommendedTransformers,
	remapCharactersTransformer,
} from "obscenity";

// Real names and places the dataset blocks. Found by running surnames that
// trip filters through it - the list in textFilter.names.test.ts. The
// dataset has "shitake" but not "shiitake", which the stretched-word step
// squashes into "shitake" before the blacklist sees it.
const REAL_NAMES = [
	"shiitake",
	"analise",
	"annalise",
	"bitchell",
	"cumberbatch",
	"cumming",
	"dickinson",
	"dickson",
	"fukuda",
	"fukui",
	"fukushima",
	"penistone",
	"rapeseed",
	"shitole",
	"wankel",
];

// The recommended transformers catch leetspeak, lookalike letters and
// stretched words ("sh1t", "fuuuck"). The dataset's whitelist keeps the usual
// false positives like "Scunthorpe" and "assassin" out.
const dataset = englishDataset.build();
const matcher = new RegExpMatcher({
	...dataset,
	whitelistedTerms: [...(dataset.whitelistedTerms ?? []), ...REAL_NAMES],
	...englishRecommendedTransformers,
});

// Words the list blocks that belong on a slide - "anal canal", "ABO group",
// "ejaculatory duct". Fine in text, still turned down as a name.
const CLINICAL_WORDS = new Set(["abo", "anal", "anus", "ejaculate", "penis", "semen", "sex", "vagina"]);

// The same for ones that are only clinical in a longer word or phrase.
const CLINICAL_PHRASES = ["assmann", "dickkopf", "faggot cell", "growth retard", "prick test", "retardation", "spastic colon", "spasticity", "vandyke"];

// Leetspeak without 2, 4, 5, 6, 7, ( and /, as text here is full of ids and
// units - the library's reads "(um)", "block A55" and "slide 455" as swearing.
const textLeetspeak = remapCharactersTransformer({ a: "@", e: "3", i: "1!", o: "0", s: "$" });
const LEETSPEAK_STEP = 1;

const textDataset = new DataSet<{ originalWord: string }>()
	.addAll(englishDataset)
	.removePhrasesIf((phrase) => CLINICAL_WORDS.has(phrase.metadata!.originalWord))
	.build();
const textMatcher = new RegExpMatcher({
	...textDataset,
	whitelistedTerms: [...(textDataset.whitelistedTerms ?? []), ...REAL_NAMES, ...CLINICAL_PHRASES],
	blacklistMatcherTransformers: englishRecommendedBlacklistMatcherTransformers.map((step, i) => (i === LEETSPEAK_STEP ? textLeetspeak : step)),
	whitelistMatcherTransformers: englishRecommendedTransformers.whitelistMatcherTransformers,
});
// Stars, as the default picks random symbols and they'd change on every render.
const censor = new TextCensor().setStrategy(asteriskCensorStrategy());

// "f u c k", "f.u.c.k" - three or more single letters with a gap between each.
// Only runs of single letters, so "Ana L Smith" doesn't become "analsmith".
const SPACED_LETTERS = /(?<![\p{L}\p{N}])\p{L}(?:[ ._-]\p{L}(?![\p{L}\p{N}])){2,}/gu;

function closeUp(text: string): string {
	return text.replace(SPACED_LETTERS, (run) => run.replace(/[ ._-]/g, ""));
}

const NAME_MIN = 2;
const NAME_MAX = 24;
// Letters and numbers in any script, plus space, dash, underscore, full stop
// and apostrophe. Keeps out emoji, symbols and invisible characters.
const NAME_CHARS = /^[\p{L}\p{M}\p{N} ._'-]+$/u;

// Names that are also swear words, let through in a name when they're a whole
// word - "Dick Turpin", but not "Dickhead". Not in REAL_NAMES, since that
// works on any part of a word and would let "dickhead" through too. Only for
// names - other text still flags them.
const NAME_WORDS = /(?<!\p{L})(?:dick)(?!\p{L})/giu;

function tidyName(raw: string): string {
	return raw.normalize("NFC").trim().replace(/\s+/g, " ");
}

function isClean(text: string): boolean {
	return !matcher.hasMatch(text) && !matcher.hasMatch(closeUp(text));
}

// For showing what someone typed - a label, notes, a message, a session's name.
// Only where it's shown: edit boxes, files and the store keep what was typed.
function censorText(text: string): string {
	return censor.applyTo(text, textMatcher.getAllMatches(text));
}

// Null when the name is fine, otherwise what to tell the person.
function nameProblem(raw: string): string | null {
	const name = tidyName(raw);
	if (name.length < NAME_MIN) return `At least ${NAME_MIN} characters`;
	if (name.length > NAME_MAX) return `At most ${NAME_MAX} characters`;
	if (!NAME_CHARS.test(name)) return "Letters, numbers, spaces and - _ . ' only";
	if (!/[\p{L}\p{N}]/u.test(name)) return "Needs at least one letter or number";
	if (!isClean(name.replace(NAME_WORDS, "_"))) return "Pick a different name";
	return null;
}

export { NAME_MAX, NAME_MIN, censorText, isClean, nameProblem, tidyName };
