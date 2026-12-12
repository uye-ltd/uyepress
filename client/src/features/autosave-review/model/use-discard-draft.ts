import { useDraftSaver } from './saver-context';

/** Returns a function that forgets a review's unsaved draft, for a review that was deleted. */
export function useDiscardDraft(): (id: string) => void {
  return useDraftSaver().discard;
}
