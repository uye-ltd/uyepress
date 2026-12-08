import type { JSONContent } from '@tiptap/core';

import type { BodyMark, BodyNode, ReviewBody } from '@/entities/review';

const PLAIN_MARKS = new Set(['bold', 'italic', 'underline', 'strike', 'code', 'spoiler']);

/** Body of a review nobody has written yet. */
const EMPTY_BODY: ReviewBody = { type: 'doc', content: [{ type: 'paragraph' }] };

/** Editor content for a stored body; an empty document when there is none. */
export function toEditorContent(body: ReviewBody | null): JSONContent {
  // The editor only reads the document; the readonly body fits its mutable JSON type.
  return (body ?? EMPTY_BODY) as JSONContent;
}

/** Whether `url` may be a link in a post: http, https, or tg. */
export function isAllowedLink(url: string): boolean {
  return /^(https?:\/\/[^\s]+|tg:\/\/[^\s]+)$/i.test(url.trim());
}

/** Adds `https://` to a URL typed without a scheme. */
export function normalizeLink(url: string): string {
  const trimmed = url.trim();
  return /^[a-z][a-z\d+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function toMarks(marks: JSONContent['marks']): BodyMark[] {
  const result: BodyMark[] = [];
  for (const mark of marks ?? []) {
    if (PLAIN_MARKS.has(mark.type)) {
      result.push({ type: mark.type });
    } else if (mark.type === 'link' && typeof mark.attrs?.['href'] === 'string') {
      result.push({ type: 'link', attrs: { href: mark.attrs['href'] } });
    }
  }
  return result;
}

function toInline(nodes: readonly JSONContent[] | undefined): BodyNode[] {
  const result: BodyNode[] = [];
  for (const node of nodes ?? []) {
    if (node.type === 'text' && typeof node.text === 'string') {
      const marks = toMarks(node.marks);
      result.push(
        marks.length > 0
          ? { type: 'text', text: node.text, marks }
          : { type: 'text', text: node.text },
      );
    } else if (node.type === 'hardBreak') {
      result.push({ type: 'hardBreak' });
    }
  }
  return result;
}

function toParagraph(node: JSONContent): BodyNode {
  const content = toInline(node.content);
  return content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };
}

/**
 * Converts editor JSON to the body contract the server validates: only the allowed nodes and
 * marks, and links with an `href` and nothing else.
 */
export function toReviewBody(json: JSONContent): ReviewBody {
  const content: BodyNode[] = [];
  for (const node of json.content ?? []) {
    if (node.type === 'paragraph') {
      content.push(toParagraph(node));
    } else if (node.type === 'blockquote') {
      const paragraphs = (node.content ?? []).filter((child) => child.type === 'paragraph');
      content.push({ type: 'blockquote', content: paragraphs.map(toParagraph) });
    }
  }
  return { type: 'doc', content };
}
