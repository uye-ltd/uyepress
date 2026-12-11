import type { ReactNode } from 'react';

import { CoverThumbnail } from '@/entities/cover';
import type { Cover } from '@/entities/cover';
import { Icon, VisuallyHidden } from '@/shared/ui';

import { coverFormat, coverResolution, coverSource } from '../model/describe-cover';

import styles from './cover-tile.module.css';

export interface CoverTileProps {
  readonly cover: Cover;
  /** 1-based position among the covers. */
  readonly position: number;
  /** Whether the cover is on display. */
  readonly shown: boolean;
  /** Whether the review uses the cover. */
  readonly selected: boolean;
  readonly onShow: () => void;
}

/** Button with a cover's thumbnail, source, resolution and format. */
export function CoverTile({ cover, position, shown, selected, onShow }: CoverTileProps): ReactNode {
  const format = coverFormat(cover);
  return (
    <button
      type="button"
      className={styles.tile}
      aria-current={shown ? 'true' : undefined}
      onClick={onShow}
    >
      <VisuallyHidden>{`Cover ${String(position)}${selected ? ', current' : ''}: `}</VisuallyHidden>
      <span className={styles.picture}>
        <CoverThumbnail src={cover.thumbnail_url ?? cover.image_url} alt="" size="fill" />
        {selected && (
          <span className={styles.mark}>
            <Icon name="check" size="sm" />
          </span>
        )}
      </span>
      <span className={styles.caption}>
        <span className={styles.source}>{coverSource(cover)}</span>{' '}
        <span>{coverResolution(cover)}</span>
        {format !== null && (
          <>
            {' '}
            <span>{format}</span>
          </>
        )}
      </span>
    </button>
  );
}
