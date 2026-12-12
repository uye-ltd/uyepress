import type { ReactNode } from 'react';

import type { Review, TagSuggestion, TechPart } from '@/entities/review';
import { isLookupActive } from '@/entities/review';
import { TechPartForm } from '@/features/edit-tech-part';
import { Panel } from '@/shared/ui';

import styles from './tech-section.module.css';

export interface TechSectionProps {
  readonly review: Review;
  readonly tech: TechPart;
  readonly suggestions: readonly TagSuggestion[];
  readonly onChange: (tech: TechPart) => void;
}

/** Panel with the tech part form, locked while the lookup may still fill it in. */
export function TechSection({ review, tech, suggestions, onChange }: TechSectionProps): ReactNode {
  const lookupActive = isLookupActive(review.lookup_status);
  return (
    <Panel label="Tech part">
      {lookupActive && (
        <p className={styles.hint} role="status" data-selectable>
          The tech part fills in when the lookup finishes.
        </p>
      )}
      <TechPartForm
        tech={tech}
        techAuto={review.tech_auto}
        suggestions={suggestions}
        disabled={lookupActive}
        onChange={onChange}
      />
    </Panel>
  );
}
