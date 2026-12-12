import { useNavigate, useParams, useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { ReviewDraftProvider } from '@/features/autosave-review';
import { ReviewSidebar } from '@/widgets/review-sidebar';

import styles from './workspace-layout.module.css';

/** Review sidebar next to the admin screen; it and the draft saver persist across reviews. */
export function WorkspaceLayout({ children }: { readonly children: ReactNode }): ReactNode {
  const { reviewId } = useParams({ strict: false });
  const navigate = useNavigate();
  const router = useRouter();
  const open = (id: string): void => {
    void navigate({ to: '/admin/reviews/$reviewId', params: { reviewId: id } });
  };
  return (
    <ReviewDraftProvider>
      <div className={styles.workspace}>
        <aside className={styles.sidebar}>
          <ReviewSidebar
            activeReviewId={reviewId}
            getHref={(id) =>
              router.buildLocation({ to: '/admin/reviews/$reviewId', params: { reviewId: id } })
                .href
            }
            onSelect={open}
            onCreated={(review) => {
              open(review.id);
            }}
          />
        </aside>
        <div className={styles.content}>{children}</div>
      </div>
    </ReviewDraftProvider>
  );
}
