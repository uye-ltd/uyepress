import { useNavigate, useParams } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { Tabs } from '@/shared/ui';
import type { TabItem } from '@/shared/ui';
import { ReferencePanel } from '@/widgets/reference-panel';
import { ReviewEditor } from '@/widgets/review-editor';

import styles from './review-page.module.css';

/** Review workspace: the editor and, beside it, the side panel tabs. */
export function ReviewPage(): ReactNode {
  const { reviewId = '' } = useParams({ strict: false });
  const navigate = useNavigate();
  // Side panel tabs; the post preview joins them as a second tab.
  const sideTabs: TabItem[] = [
    { value: 'reference', label: 'Reference', content: <ReferencePanel reviewId={reviewId} /> },
  ];
  return (
    <div className={styles.page}>
      <section className={styles.editor} aria-label="Editor">
        <ReviewEditor
          reviewId={reviewId}
          onDeleted={() => {
            void navigate({ to: '/' });
          }}
        />
      </section>
      <aside className={styles.side} aria-label="Side panel">
        <Tabs label="Side panel" items={sideTabs} />
      </aside>
    </div>
  );
}
