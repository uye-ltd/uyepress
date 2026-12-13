import type { ReactNode } from 'react';

import { formatPublishedDate } from '@/entities/published-review';
import { PostText } from '@/entities/review';
import type { Review } from '@/entities/review';
import { Panel } from '@/shared/ui';

import styles from './archive-texts.module.css';

function ArchiveIntro({ review }: { readonly review: Review }): ReactNode {
  const archive = review.archive ?? null;
  if (archive === null) {
    return (
      <p className={styles.note} data-selectable>
        No archive metadata.
      </p>
    );
  }
  return (
    <p className={styles.note} data-selectable>
      {`Historical date: ${formatPublishedDate(archive.published_at, 'long')}.`}
      {archive.vk_url === null ? null : (
        <>
          {' '}
          <a href={archive.vk_url} target="_blank" rel="noreferrer" className={styles.link}>
            Open in VK ↗
          </a>
        </>
      )}
    </p>
  );
}

type ArchivePost = NonNullable<NonNullable<Review['archive']>['posts']>[number];

function SourcePost({ post }: { readonly post: ArchivePost }): ReactNode {
  return (
    <article className={styles.post}>
      <p className={styles.meta}>
        <span data-selectable>
          {formatPublishedDate(post.published_at, 'long')}
          {post.signature === null ? '' : ` · ${post.signature}`}
        </span>
        <a href={post.url} target="_blank" rel="noreferrer" className={styles.link}>
          Open in VK ↗
        </a>
      </p>
      <PostText text={post.text} entities={post.entities} />
    </article>
  );
}

/** Read-only source texts of an archive card; their markup is fixed by the migration ledger. */
export function ArchiveTexts({ review }: { readonly review: Review }): ReactNode {
  const posts = review.archive?.posts ?? [];
  return (
    <Panel label="Source posts">
      <ArchiveIntro review={review} />
      {posts.length === 0 ? (
        <p className={styles.note} data-selectable>
          This card has no source text. The tech part and References are shown below.
        </p>
      ) : (
        <div className={styles.posts}>
          {posts.map((post) => (
            <SourcePost key={post.vk_id} post={post} />
          ))}
        </div>
      )}
    </Panel>
  );
}
