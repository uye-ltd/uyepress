import { useNavigate, useParams } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { Tabs } from '@/shared/ui';
import type { TabItem } from '@/shared/ui';
import { PostPreview } from '@/widgets/post-preview';
import { ReferencePanel } from '@/widgets/reference-panel';
import { ReviewEditor } from '@/widgets/review-editor';

import styles from './review-page.module.css';

/** Review workspace: the editor and, beside it, the side panel tabs. */
export function ReviewPage(): ReactNode {
  const { reviewId = '' } = useParams({ strict: false });
  const navigate = useNavigate();
  // The preview comes first: it shows how the post reads while the author types.
  const sideTabs: TabItem[] = [
    { value: 'preview', label: 'Preview', content: <PostPreview reviewId={reviewId} /> },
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
