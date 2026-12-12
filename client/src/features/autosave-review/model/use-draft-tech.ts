import type { TechPart } from '@/entities/review';

import { useDraftStore } from './draft-store';

/** Returns the tech part of a review's draft, or undefined before the editor opens the review. */
export function useDraftTech(reviewId: string): TechPart | undefined {
  return useDraftStore((state) => state.drafts[reviewId]?.tech);
}
