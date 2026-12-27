import { defaultFilter } from 'cmdk';

// cmdk indexes the lowercased query by its original UTF-16 length. İ expands
// to i + combining dot, which can skip the end of the query on repeated keys.
// Normalize only for scoring, keeping the original filenames and command IDs.
export function normalizeCommandText(value: string): string {
  const text = value.normalize('NFC');
  return text.includes('İ') || text.includes('\u0307')
    ? text.replace(/İ|I\u0307/g, 'I').replaceAll('i\u0307', 'i')
    : text;
}

export function commandFilter(value: string, search: string, keywords?: string[]): number {
  return defaultFilter(
    normalizeCommandText(value),
    normalizeCommandText(search),
    keywords?.map(normalizeCommandText),
  );
}
