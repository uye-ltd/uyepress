import type { ReactNode } from 'react';

import { PostText } from '@/entities/review';
import type { RenderedPost } from '@/entities/review';

import styles from './post-preview.module.css';

/** The post as a Telegram message: cover, then text, in the chosen mode. */
export function PostCard({
  post,
  coverUrl,
}: {
  readonly post: RenderedPost;
  readonly coverUrl: string | null;
}): ReactNode {
  const cover =
    coverUrl === null ? (
      <div className={styles.noCover}>No cover</div>
    ) : (
      <img className={styles.cover} src={coverUrl} alt="Cover" />
    );
  return (
    <article className={styles.card} data-mode={post.mode}>
      {post.mode === 'caption' ? (
        cover
      ) : (
        <div className={styles.linkPreview} aria-label="Link preview">
          {cover}
        </div>
      )}
      {post.text === '' ? (
        <p className={styles.empty}>The post is empty.</p>
      ) : (
        <PostText text={post.text} entities={post.entities} />
      )}
    </article>
  );
}
