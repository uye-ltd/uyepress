import { useEffect, useRef } from 'react';

export interface ViewerKeyActions {
  readonly previous: () => void;
  readonly next: () => void;
  readonly zoomIn: () => void;
  readonly zoomOut: () => void;
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

function handlerFor(key: string, actions: ViewerKeyActions): (() => void) | undefined {
  switch (key) {
    case 'ArrowLeft':
      return actions.previous;
    case 'ArrowRight':
      return actions.next;
    case '+':
    case '=':
      return actions.zoomIn;
    case '-':
      return actions.zoomOut;
    default:
      return undefined;
  }
}

/** Left and Right page the covers; `+`, `=` and `-` zoom. Ignores typing and shortcuts with modifiers. */
export function useViewerKeys(actions: ViewerKeyActions): void {
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (isTyping(event.target)) {
        return;
      }
      const handler = handlerFor(event.key, latest.current);
      if (handler !== undefined) {
        event.preventDefault();
        handler();
      }
    };
    // Captured, because the dialog stops keys from reaching the document while it holds focus.
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);
}
