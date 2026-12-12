import { useState } from 'react';
import type { ReactNode } from 'react';

import styles from './cover-thumbnail.module.css';

export interface CoverThumbnailProps {
  /** Image URL; a placeholder is shown when it is missing or fails to load. */
  readonly src: string | null;
  /** Text alternative; empty for decorative thumbnails next to a visible title. */
  readonly alt: string;
  readonly size?: 'sm' | 'lg' | 'fill';
}

/** Square cover image with a placeholder. */
export function CoverThumbnail({ src, alt, size = 'sm' }: CoverThumbnailProps): ReactNode {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (src === null || failedSrc === src) {
    return alt === '' ? (
      <span className={styles.placeholder} data-size={size} aria-hidden="true" />
    ) : (
      <span className={styles.placeholder} data-size={size} role="img" aria-label={alt} />
    );
  }
  return (
    <img
      className={styles.image}
      data-size={size}
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => {
        setFailedSrc(src);
      }}
    />
  );
}
