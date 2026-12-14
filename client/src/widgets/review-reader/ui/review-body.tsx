import type { ReactNode } from 'react';

import { formatPublishedDate } from '@/entities/published-review';
import type { PublishedReview } from '@/entities/published-review';
import { PostText } from '@/entities/review';
import { ChipButton } from '@/shared/ui';

import styles from './review-reader.module.css';

export interface ReviewBodyProps {
  readonly review: PublishedReview;
  /** Hashtags the list is filtered by. */
  readonly selectedTags: readonly string[];
  readonly onToggleTag: (tag: string) => void;
}

/** The author's text, the hashtags that filter the list, and the links of the post. */
export function ReviewBody({ review, selectedTags, onToggleTag }: ReviewBodyProps): ReactNode {
  const posts = (review.posts ?? []).filter((post) => post.body.text !== '');
  const archived = review.status === 'archive';

  return (
    <section className={styles.body} aria-label="Review">
      {posts.length > 0 ? (
        <div className={styles.archivePosts}>
          {posts.map((post) => (
            <article key={post.vk_id} className={styles.archivePost}>
              <p className={styles.archiveMeta}>
                <span data-selectable>
                  {formatPublishedDate(post.published_at, 'long')}
                  {post.signature === null ? '' : ` · ${post.signature}`}
                </span>
                <a href={post.url} target="_blank" rel="noreferrer" className={styles.link}>
                  Open in VK ↗
                </a>
              </p>
              <PostText text={post.body.text} entities={post.body.entities} tone="site" />
            </article>
          ))}
        </div>
      ) : archived ? null : review.body.text === '' ? (
        <p className={styles.muted}>The review has no text.</p>
      ) : (
        <PostText text={review.body.text} entities={review.body.entities} tone="site" />
      )}
      {review.tags.length > 0 && (
        <div className={styles.tags} role="group" aria-label="Hashtags">
          {review.tags.map((tag) => (
            <ChipButton
              key={tag}
              variant="toggle"
              pressed={selectedTags.includes(tag)}
              title={`Show reviews tagged #${tag}`}
              onClick={() => {
                onToggleTag(tag);
              }}
            >
              #{tag}
            </ChipButton>
          ))}
        </div>
      )}
      {review.links.length > 0 && (
        <p className={styles.links}>
          {review.links.map((link, index) => (
            <span key={link.url}>
              {index > 0 && ' // '}
              <a href={link.url} target="_blank" rel="noreferrer" className={styles.link}>
                {link.name}
              </a>
            </span>
          ))}
        </p>
      )}
    </section>
  );
}
