/** How close a post is to its length limit. */
export type LengthState = 'ok' | 'near' | 'over';

/** Share of the limit above which the counter warns. */
const WARNING_RATIO = 0.9;

/** Classifies a post length: over the limit, above 90% of it, or fine. */
export function lengthState(length: number, limit: number): LengthState {
  if (length > limit) {
    return 'over';
  }
  return length > limit * WARNING_RATIO ? 'near' : 'ok';
}
