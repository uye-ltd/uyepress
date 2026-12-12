import type { ReactNode } from 'react';

import { TagGroups } from '@/entities/dossier';
import type { Tag } from '@/entities/dossier';
import { normalizeHashtag } from '@/features/edit-tech-part';
import { ChipButton } from '@/shared/ui';

export interface TagsTabProps {
  readonly tags: readonly Tag[];
  /** Hashtags already in the tech part. */
  readonly selected: readonly string[];
  readonly onAdd: (hashtag: string) => void;
}

/** All tags of the dossier grouped by kind; clicking one adds its hashtag to the tech part. */
export function TagsTab({ tags, selected, onAdd }: TagsTabProps): ReactNode {
  return (
    <TagGroups
      tags={tags}
      renderName={(tag) => {
        const hashtag = normalizeHashtag(tag.name);
        const added = selected.includes(hashtag);
        return (
          <ChipButton
            selectable
            label={added ? `#${hashtag} added` : `Add #${hashtag}`}
            pressed={added}
            disabled={added || hashtag === ''}
            onClick={() => {
              onAdd(hashtag);
            }}
          >
            {tag.name}
          </ChipButton>
        );
      }}
    />
  );
}
