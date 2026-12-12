import type { PostEntity } from '../model/publication';

/** A piece of post text: plain, or an entity around more pieces. */
export type PostNode =
  | { readonly kind: 'text'; readonly text: string }
  | {
      readonly kind: 'entity';
      readonly entity: PostEntity;
      readonly children: readonly PostNode[];
    };

const ORDER: readonly PostEntity['type'][] = [
  'blockquote',
  'text_link',
  'bold',
  'italic',
  'underline',
  'strikethrough',
  'spoiler',
  'code',
];

const end = (entity: PostEntity): number => entity.offset + entity.length;

function sorted(entities: readonly PostEntity[]): PostEntity[] {
  return [...entities].sort(
    (a, b) =>
      a.offset - b.offset || b.length - a.length || ORDER.indexOf(a.type) - ORDER.indexOf(b.type),
  );
}

function build(
  text: string,
  start: number,
  stop: number,
  entities: readonly PostEntity[],
): PostNode[] {
  const nodes: PostNode[] = [];
  let position = start;
  let queue = sorted(entities);
  const pushText = (to: number): void => {
    if (to > position) {
      nodes.push({ kind: 'text', text: text.slice(position, to) });
      position = to;
    }
  };
  for (let entity = queue.shift(); entity !== undefined; entity = queue.shift()) {
    const from = Math.max(entity.offset, position);
    const to = Math.min(end(entity), stop);
    if (to <= from) {
      continue;
    }
    pushText(from);
    const inner: PostEntity[] = [];
    const rest: PostEntity[] = [];
    for (const other of queue) {
      if (other.offset >= to) {
        rest.push(other);
      } else if (end(other) <= to) {
        inner.push(other);
      } else {
        // An entity crossing this one's end is split into the part inside and the part after.
        inner.push({ ...other, length: to - other.offset });
        rest.push({ ...other, offset: to, length: end(other) - to });
      }
    }
    nodes.push({ kind: 'entity', entity, children: build(text, from, to, inner) });
    position = to;
    queue = sorted(rest);
  }
  pushText(stop);
  return nodes;
}

/**
 * Nests Telegram entities over `text`. Offsets count UTF-16 code units, as JavaScript strings do,
 * so they slice the text directly; overlapping entities are split to nest.
 */
export function toPostNodes(text: string, entities: readonly PostEntity[]): PostNode[] {
  return build(text, 0, text.length, entities);
}
