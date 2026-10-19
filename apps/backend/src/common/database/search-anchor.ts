/** A literal word from the ILIKE pattern narrows candidates without changing
 * the final predicate, including phrases spanning customer and vehicle fields. */
export function findSearchAnchor(pattern: string): string | undefined {
  return pattern.match(/[\p{L}\p{N}]{3,}/gu)?.sort((left, right) => right.length - left.length)[0];
}
