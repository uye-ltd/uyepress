import { create } from 'zustand';

interface AutoLookupState {
  /** Reviews whose automatic lookup was already considered in this session. */
  readonly started: ReadonlySet<string>;
}

const useAutoLookupStore = create<AutoLookupState>(() => ({ started: new Set() }));

/** Marks the review and tells whether this call was the first one; checking and marking is one step. */
export function claimAutoLookup(reviewId: string): boolean {
  const { started } = useAutoLookupStore.getState();
  if (started.has(reviewId)) {
    return false;
  }
  useAutoLookupStore.setState({ started: new Set(started).add(reviewId) });
  return true;
}

/** Forgets every claim; for tests. */
export function resetAutoLookupStore(): void {
  useAutoLookupStore.setState({ started: new Set() });
}
