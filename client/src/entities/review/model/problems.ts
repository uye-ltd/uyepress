import type { PostProblem, RenderedPost } from './publication';

/** Says what a render problem means and how to fix it. */
export function describeProblem(
  problem: PostProblem,
  post?: Pick<RenderedPost, 'length' | 'limit' | 'mode'>,
): string {
  switch (problem.code) {
    case 'too_long':
      if (post === undefined) {
        return problem.message;
      }
      return post.mode === 'caption'
        ? `The post is ${String(post.length - post.limit)} characters over the ${String(post.limit)}-character caption limit. Shorten it or switch to a text post.`
        : `The post is ${String(post.length - post.limit)} characters over the ${String(post.limit)}-character message limit. Shorten it.`;
    case 'empty_body':
      return 'Add post text or fill in the tech part.';
    case 'no_cover':
      return 'Select a cover.';
    case 'no_public_cover_url':
      return 'A text post shows the cover as a link preview, which needs a cover found online. Pick another cover or post a photo with a caption.';
    default:
      return problem.message;
  }
}
