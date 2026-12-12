import { useEffect, useRef, useState } from 'react';

import { useDebouncedValue } from '@/shared/lib/react';

/** Wait after the last key before the list is searched. */
const SEARCH_DELAY_MS = 250;

/**
 * Text of the search field: typed text is handed to `onSearch` once typing pauses, and a query
 * changed elsewhere, such as by `Clear`, replaces it.
 */
export function useSearchText(query: string, onSearch: (query: string) => void) {
  const [text, setText] = useState(query);
  const [shown, setShown] = useState(query);
  if (shown !== query) {
    setShown(query);
    setText(query);
  }
  const settled = useDebouncedValue(text, SEARCH_DELAY_MS).trim();
  const latest = useRef({ query, onSearch });
  useEffect(() => {
    latest.current = { query, onSearch };
  });
  // Only the settled text starts a search.
  useEffect(() => {
    if (settled !== latest.current.query.trim()) {
      latest.current.onSearch(settled);
    }
  }, [settled]);
  return [text, setText] as const;
}
