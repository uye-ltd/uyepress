import type { ReactNode } from 'react';

import { describeProblem } from '@/entities/review';
import type { RenderedPost } from '@/entities/review';

import styles from './post-preview.module.css';

/** What blocks publishing the post; nothing when it is ready. */
export function ProblemList({ post }: { readonly post: RenderedPost }): ReactNode {
  if (post.problems.length === 0) {
    return null;
  }
  return (
    <div className={styles.problems}>
      <h3 className={styles.problemsTitle}>Before publishing</h3>
      <ul className={styles.problemList} data-selectable>
        {post.problems.map((problem) => (
          <li key={problem.code}>{describeProblem(problem, post)}</li>
        ))}
      </ul>
    </div>
  );
}
