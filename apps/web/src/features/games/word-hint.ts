import type { DrawAndGuessPublicState } from '@thanhgaming/contracts';

// Use the server's letter counts, not the number of spaces a browser preserves.
export function groupWordHint({
  maskedWord,
  wordPartLengths,
}: Pick<DrawAndGuessPublicState, 'maskedWord' | 'wordPartLengths'>): string[] {
  const letters = Array.from(maskedWord.normalize('NFC').replace(/\s/g, ''));
  let offset = 0;
  return wordPartLengths.map((length) => {
    const group = letters.slice(offset, offset + length);
    offset += length;
    return group.join('');
  });
}
