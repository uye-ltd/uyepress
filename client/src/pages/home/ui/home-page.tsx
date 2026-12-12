import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { CreateReviewForm } from '@/features/create-review';
import { APP_NAME } from '@/shared/config';
import { Panel } from '@/shared/ui';

import styles from './home-page.module.css';

/** Start screen: what the app does and a form for the first or next review. */
export function HomePage(): ReactNode {
  const navigate = useNavigate();
  return (
    <section className={styles.page}>
      <h1 className={styles.title}>{APP_NAME}</h1>
      <Panel title="New review">
        <p className={styles.lead}>
          Music reviews, written here and published to Telegram. Pick a review on the left or start
          a new one.
        </p>
        <CreateReviewForm
          onCreated={(review) => {
            void navigate({ to: '/admin/reviews/$reviewId', params: { reviewId: review.id } });
          }}
        />
      </Panel>
    </section>
  );
}
