import type {
  AppServicesRenderEntityType as EntityType,
  Cover,
  PostEntity,
  PostMode,
  PostProblem,
  RenderedPost,
  TechPart,
} from '@/shared/api';

// A mock of the server's `app.services.render.render_post` for MSW handlers only. The server stays
// the source of truth: the application never renders posts itself.

const LIMITS: Readonly<Record<PostMode, number>> = { caption: 1024, text: 4096 };

const MARK_ENTITIES: Readonly<Record<string, EntityType>> = {
  bold: 'bold',
  italic: 'italic',
  underline: 'underline',
  strike: 'strikethrough',
  code: 'code',
  spoiler: 'spoiler',
};

const ENTITY_ORDER: readonly EntityType[] = [
  'blockquote',
  'text_link',
  'bold',
  'italic',
  'underline',
  'strikethrough',
  'spoiler',
  'code',
];

interface MockNode {
  readonly type?: unknown;
  readonly text?: unknown;
  readonly content?: unknown;
  readonly marks?: unknown;
  readonly attrs?: unknown;
}

type SpanKey = string;

function children(node: MockNode | object): MockNode[] {
  if (!('content' in node)) {
    return [];
  }
  return Array.isArray(node.content) ? (node.content as MockNode[]) : [];
}

function isBlank(block: MockNode): boolean {
  if (block.type === 'blockquote') {
    return children(block).every(isBlank);
  }
  return (
    children(block)
      .map((node) => (typeof node.text === 'string' ? node.text : ''))
      .join('')
      .trim() === ''
  );
}

function spanKey(mark: MockNode): SpanKey | undefined {
  if (mark.type === 'link') {
    const href = (mark.attrs as { href?: unknown } | undefined)?.href;
    return typeof href === 'string' ? `text_link ${href}` : undefined;
  }
  return typeof mark.type === 'string' ? MARK_ENTITIES[mark.type] : undefined;
}

function entityOf(key: SpanKey, offset: number, length: number): PostEntity {
  const [type, url] = key.split(' ', 2) as [EntityType, string | undefined];
  return url === undefined ? { type, offset, length } : { type, offset, length, url };
}

/** Accumulates text and merges adjacent runs with the same mark, like the server's `TextBuilder`. */
class TextBuilder {
  text = '';
  readonly entities: PostEntity[] = [];
  private readonly open = new Map<SpanKey, number>();

  get position(): number {
    // JavaScript strings count UTF-16 code units, like Telegram.
    return this.text.length;
  }

  append(text: string, keys: readonly SpanKey[] = []): void {
    for (const key of [...this.open.keys()]) {
      if (!keys.includes(key)) {
        this.close(key);
      }
    }
    for (const key of keys) {
      if (!this.open.has(key)) {
        this.open.set(key, this.position);
      }
    }
    this.text += text;
  }

  addEntity(type: EntityType, start: number): void {
    if (this.position > start) {
      this.entities.push({ type, offset: start, length: this.position - start });
    }
  }

  closeAll(): void {
    for (const key of [...this.open.keys()]) {
      this.close(key);
    }
  }

  private close(key: SpanKey): void {
    const start = this.open.get(key) ?? this.position;
    this.open.delete(key);
    if (this.position > start) {
      this.entities.push(entityOf(key, start, this.position - start));
    }
  }
}

function renderParagraph(builder: TextBuilder, paragraph: MockNode): void {
  for (const node of children(paragraph)) {
    const marks = Array.isArray(node.marks) ? (node.marks as MockNode[]) : [];
    const keys = marks.flatMap((mark) => spanKey(mark) ?? []);
    if (node.type === 'hardBreak') {
      builder.append('\n', keys);
    } else if (typeof node.text === 'string') {
      builder.append(node.text, keys);
    }
  }
  builder.closeAll();
}

function renderBlock(builder: TextBuilder, block: MockNode): void {
  if (block.type !== 'blockquote') {
    renderParagraph(builder, block);
    return;
  }
  const start = builder.position;
  children(block)
    .filter((paragraph) => !isBlank(paragraph))
    .forEach((paragraph, index) => {
      if (index > 0) {
        builder.append('\n');
      }
      renderParagraph(builder, paragraph);
    });
  builder.addEntity('blockquote', start);
}

function appendSeparator(builder: TextBuilder): void {
  if (builder.position > 0) {
    builder.append('\n\n');
  }
}

function referenceLines(tech: TechPart): string[] {
  const album = [tech.title.trim(), String(tech.year ?? '')]
    .filter((part) => part !== '')
    .join(', ');
  const label = tech.label?.trim() ?? '';
  return [tech.artist.trim(), album, label === '' ? '' : `(${label})`].filter(
    (line) => line !== '',
  );
}

function appendTech(builder: TextBuilder, tech: TechPart, siteUrl: string | null): void {
  const lines = referenceLines(tech);
  if (lines.length > 0) {
    appendSeparator(builder);
    builder.append(lines.join('\n'), ['code']);
    builder.closeAll();
  }
  const tags = tech.tags ?? [];
  if (tags.length > 0) {
    appendSeparator(builder);
    builder.append(tags.map((tag) => `#${tag}`).join(' '));
  }
  const links = [
    ...tech.links.map((slot) => ({ name: slot.service, url: slot.url, enabled: slot.enabled })),
    ...(tech.extra_links ?? []),
    { name: 'uyepress', url: siteUrl, enabled: true },
  ].filter((link) => link.enabled !== false && Boolean(link.url));
  if (links.length > 0) {
    appendSeparator(builder);
    links.forEach((link, index) => {
      if (index > 0) {
        builder.append(' // ');
      }
      builder.append(link.name, [`text_link ${link.url ?? ''}`]);
    });
    builder.closeAll();
  }
}

function trim(text: string, entities: readonly PostEntity[]): [string, PostEntity[]] {
  const stripped = text.trim();
  if (stripped === '') {
    return ['', []];
  }
  const shift = text.length - text.trimStart().length;
  return [
    stripped,
    entities.flatMap((entity) => {
      const start = Math.max(entity.offset - shift, 0);
      const end = Math.min(entity.offset + entity.length - shift, stripped.length);
      return end > start ? [{ ...entity, offset: start, length: end - start }] : [];
    }),
  ];
}

function problemsOf(mode: PostMode, cover: Cover | null, length: number): PostProblem[] {
  const problems: PostProblem[] = [];
  const limit = LIMITS[mode];
  if (length > limit) {
    const noun = mode === 'caption' ? 'caption' : 'message';
    problems.push({
      code: 'too_long',
      message: `The post is ${String(length)} characters; a ${noun} allows ${String(limit)}`,
    });
  }
  if (length === 0) {
    problems.push({ code: 'empty_body', message: 'The rendered post is empty' });
  }
  if (cover === null) {
    problems.push({ code: 'no_cover', message: 'Select a cover' });
  } else if (mode === 'text' && !cover.public_url) {
    problems.push({
      code: 'no_public_cover_url',
      message: 'A text post shows the cover as a link preview and needs a cover with a public URL',
    });
  }
  return problems;
}

function renderText(body: unknown, tech: TechPart | null, siteUrl: string | null) {
  const blocks = children(body ?? {});
  const builder = new TextBuilder();
  blocks
    .filter((block) => !isBlank(block))
    .forEach((block, index) => {
      if (index > 0) {
        builder.append('\n\n');
      }
      renderBlock(builder, block);
    });
  if (tech !== null) {
    appendTech(builder, tech, siteUrl);
  }
  builder.closeAll();

  const [text, entities] = trim(builder.text, builder.entities);
  entities.sort(
    (a, b) =>
      a.offset - b.offset ||
      b.length - a.length ||
      ENTITY_ORDER.indexOf(a.type) - ENTITY_ORDER.indexOf(b.type),
  );
  return { text, entities };
}

/** Renders only the author's text, as the public review shows it. */
export function renderBodyMock(body: unknown): { text: string; entities: PostEntity[] } {
  return renderText(body, null, null);
}

/**
 * Renders a body and tech part as Telegram text and entities, mimicking the server; `siteUrl` is
 * the review's public page, linked last.
 */
export function renderPostMock(
  body: unknown,
  tech: TechPart,
  mode: PostMode,
  cover: Cover | null,
  siteUrl: string | null = null,
): RenderedPost {
  const { text, entities } = renderText(body, tech, siteUrl);
  return {
    text,
    entities,
    length: text.length,
    limit: LIMITS[mode],
    mode,
    problems: problemsOf(mode, cover, text.length),
  };
}
