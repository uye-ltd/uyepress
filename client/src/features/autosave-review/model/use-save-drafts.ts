import { useDraftStore } from './draft-store';
import { useDraftSaver } from './saver-context';

/** Returns a function that saves every draft now and resolves to whether the server has every edit. */
export function useSaveDrafts(): () => Promise<boolean> {
  const saver = useDraftSaver();
  return async () => {
    await saver.flushAll();
    return Object.values(useDraftStore.getState().drafts).every(
      (draft) => draft.dirty.length === 0 && !draft.saving,
    );
  };
}
