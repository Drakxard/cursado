export interface SearchOptions {
  matchCase: boolean;
  matchAccents: boolean;
  wholeWord: boolean;
}
export const DEFAULT_SEARCH_OPTIONS: SearchOptions = { matchCase: false, matchAccents: false, wholeWord: false };
export interface TextMatch { start: number; end: number }
export interface SearchItem { id: string; text: string }
export interface BoardMatch extends TextMatch { id: string; occurrence: number }

function normalized(text: string, options: SearchOptions) {
  let value = "", offset = 0;
  const positions: TextMatch[] = [];
  for (const char of text) {
    let folded = options.matchAccents ? char : char.normalize("NFD").replace(/\p{M}/gu, "");
    if (!options.matchCase) folded = folded.toLowerCase();
    value += folded;
    for (let i = 0; i < folded.length; i++) positions.push({ start: offset, end: offset + char.length });
    // A separately encoded accent belongs to the preceding character's range.
    if (!folded && positions.length) positions[positions.length - 1]!.end = offset + char.length;
    offset += char.length;
  }
  return { value, positions };
}

export function findTextMatches(text: string, query: string, options = DEFAULT_SEARCH_OPTIONS): TextMatch[] {
  if (!query.trim()) return [];
  const needle = normalized(query, options).value;
  if (!needle) return [];
  const haystack = normalized(text, options), matches: TextMatch[] = [];
  for (let at = haystack.value.indexOf(needle); at !== -1; at = haystack.value.indexOf(needle, at + needle.length)) {
    if (options.wholeWord && (/\p{L}|\p{N}|_/u.test(haystack.value[at - 1] ?? "") ||
        /\p{L}|\p{N}|_/u.test(haystack.value[at + needle.length] ?? ""))) continue;
    matches.push({ start: haystack.positions[at]!.start, end: haystack.positions[at + needle.length - 1]!.end });
  }
  return matches;
}

export function findBoardMatches(items: SearchItem[], query: string, options = DEFAULT_SEARCH_OPTIONS): BoardMatch[] {
  return items.flatMap(item => findTextMatches(item.text, query, options)
    .map((match, occurrence) => ({ ...match, id: item.id, occurrence })));
}
