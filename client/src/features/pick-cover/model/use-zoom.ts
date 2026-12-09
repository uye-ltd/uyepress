import { useState } from 'react';

/** Zoom steps in tenths, so the factor never accumulates float errors. */
const MIN = 10;
const MAX = 40;
const TOGGLED = 20;

/** Zoom factor of the cover viewer: 1.0x to 4.0x in steps of 0.1. */
export function useZoom() {
  const [tenths, setTenths] = useState(MIN);
  const set = (value: number): void => {
    setTenths(Math.min(MAX, Math.max(MIN, Math.round(value))));
  };
  return {
    factor: tenths / 10,
    label: `${(tenths / 10).toFixed(1)}x`,
    zoomed: tenths > MIN,
    canZoomIn: tenths < MAX,
    canZoomOut: tenths > MIN,
    zoomIn: (): void => {
      set(tenths + 1);
    },
    zoomOut: (): void => {
      set(tenths - 1);
    },
    toggle: (): void => {
      set(tenths > MIN ? MIN : TOGGLED);
    },
    reset: (): void => {
      set(MIN);
    },
  };
}
