import { useCurrentTech } from './use-current-tech';

/** Whether a review is of a compilation; the server spells its artist `VA`. */
export function useCompilation(reviewId: string): boolean {
  return useCurrentTech(reviewId)?.artist.trim().toUpperCase() === 'VA';
}
