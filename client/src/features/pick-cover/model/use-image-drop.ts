import { useEffect, useEffectEvent, useState } from 'react';

function hasFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes('Files') ?? false;
}

/** Makes the element that gets `setZone` as its ref a drop zone: reports the first dropped file and whether a file is dragged over it. */
export function useImageDrop(onFile: (file: File | undefined) => void) {
  const [zone, setZone] = useState<HTMLElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const report = useEffectEvent(onFile);
  useEffect(() => {
    if (zone === null) {
      return undefined;
    }
    const over = (event: DragEvent): void => {
      if (hasFiles(event)) {
        event.preventDefault();
        setDragging(true);
      }
    };
    const leave = (event: DragEvent): void => {
      if (!(event.relatedTarget instanceof Node) || !zone.contains(event.relatedTarget)) {
        setDragging(false);
      }
    };
    const drop = (event: DragEvent): void => {
      event.preventDefault();
      setDragging(false);
      report(event.dataTransfer?.files[0]);
    };
    zone.addEventListener('dragover', over);
    zone.addEventListener('dragleave', leave);
    zone.addEventListener('drop', drop);
    return () => {
      zone.removeEventListener('dragover', over);
      zone.removeEventListener('dragleave', leave);
      zone.removeEventListener('drop', drop);
    };
  }, [zone]);
  return { setZone, dragging };
}
