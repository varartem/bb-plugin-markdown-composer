import { common, createLowlight } from "lowlight";

/**
 * Colours of code blocks. The editor asks for all blocks of a draft on every
 * edit inside one of them, and without a named language highlight.js tries each
 * of the 37 it knows. So blocks that did not change are remembered, and the
 * language guessed for a long one is kept while it is only being edited.
 */
const lowlight = createLowlight(common);

type Tree = ReturnType<typeof lowlight.highlight>;

interface Known {
  /** Null when the language had to be guessed. */
  language: string | null;
  text: string;
  tree: Tree;
  /** What was guessed, and how long the text was then. */
  guess?: { language: string | null; length: number };
}

const MAX_KNOWN = 24;
/** Of a shorter text every letter may change the guess, and it takes no time. */
const LONG = 1_000;
/** The last one used comes first. */
let known: Known[] = [];

function remember(entry: Known, replaced?: Known): Tree {
  known = [entry, ...known.filter((other) => other !== replaced)];
  if (known.length > MAX_KNOWN) known.pop();
  return entry.tree;
}

function find(language: string | null, text: string): Known | undefined {
  return known.find(
    (entry) => entry.language === language && entry.text === text,
  );
}

/** Whether one text becomes the other by a single small edit. */
function isSmallEdit(before: string, after: string): boolean {
  const shorter = Math.min(before.length, after.length);
  if (Math.max(before.length, after.length) - shorter > 80) return false;
  let start = 0;
  while (start < shorter && before[start] === after[start]) start += 1;
  let end = 0;
  while (
    end < shorter - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end += 1;
  }
  return shorter - start - end <= 80;
}

function isGuessFresh(guessed: number, length: number): boolean {
  return (
    Math.min(guessed, length) > LONG &&
    Math.abs(length - guessed) <= guessed * 0.1
  );
}

function highlight(language: string, text: string): Tree {
  const same = find(language, text);
  if (same) return remember(same, same);
  return remember({ language, text, tree: lowlight.highlight(language, text) });
}

function highlightAuto(text: string): Tree {
  const same = find(null, text);
  if (same) return remember(same, same);
  const previous = known.find(
    (entry) => entry.guess !== undefined && isSmallEdit(entry.text, text),
  );
  let guess = previous?.guess;
  if (guess?.language && isGuessFresh(guess.length, text.length)) {
    const tree = lowlight.highlight(guess.language, text);
    return remember({ language: null, text, tree, guess }, previous);
  }
  const tree = lowlight.highlightAuto(text);
  guess = { language: tree.data?.language ?? null, length: text.length };
  return remember({ language: null, text, tree, guess }, previous);
}

/** What the code block extension needs of lowlight. */
export const codeHighlighter = {
  highlight,
  highlightAuto,
  listLanguages: lowlight.listLanguages,
  registered: lowlight.registered,
};
