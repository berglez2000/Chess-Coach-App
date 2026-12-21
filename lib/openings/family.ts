/** Shown wherever a game has no opening name of ours: a custom starting position, or moves the book does not know. */
export const UNKNOWN_OPENING = "Unknown opening";

/** Opening names are looked for in the first 40 half-moves only. */
export const OPENING_BOOK_PLIES = 40;

/** The opening a variation belongs to: "Sicilian Defense: Najdorf Variation" is in the "Sicilian Defense" family. */
export function openingFamily(name: string): string {
  const colon = name.indexOf(":");
  return (colon === -1 ? name : name.slice(0, colon)).trim();
}

/** The games list narrowed to one family. Games without an opening name are listed under the unknown label. */
export function openingFamilyHref(family: string | null): string {
  return `/games?family=${encodeURIComponent(family ?? UNKNOWN_OPENING)}`;
}
