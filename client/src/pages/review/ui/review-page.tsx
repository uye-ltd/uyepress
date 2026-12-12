import { useNavigate, useParams } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { ScrollRegion, Tabs } from '@/shared/ui';
import type { TabItem } from '@/shared/ui';
import { AlbumPlayer, AlbumPlayerProvider } from '@/widgets/album-player';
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
    {
      value: 'preview',
      label: 'Preview',
      content: (
        <div className={styles.preview}>
          <ScrollRegion label="Post">
            <div className={styles.padded}>
              <PostPreview key={reviewId} reviewId={reviewId} />
            </div>
          </ScrollRegion>
          <div className={styles.player}>
            <AlbumPlayer />
          </div>
        </div>
      ),
    },
    {
      value: 'reference',
      label: 'Reference',
      content: (
        <ScrollRegion label="Reference">
          <div className={styles.padded}>
            <ReferencePanel reviewId={reviewId} />
          </div>
        </ScrollRegion>
      ),
    },
  ];
  return (
    <div className={styles.page}>
      <section className={styles.editor} aria-label="Editor">
        <ReviewEditor
          reviewId={reviewId}
          onDeleted={() => {
            void navigate({ to: '/admin' });
          }}
        />
      </section>
      <aside className={styles.side} aria-label="Side panel">
        {/* Above the tabs, so that music goes on while the preview is away. */}
        <AlbumPlayerProvider reviewId={reviewId}>
          <Tabs label="Side panel" items={sideTabs} fill />
        </AlbumPlayerProvider>
      </aside>
    </div>
  );
}
