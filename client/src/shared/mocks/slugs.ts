// A mock of the server's `app.services.slugs`: readable URL names of reviews.

const MAX_LENGTH = 80;

/** Turns an artist and title into a URL name such as `gb-herzsprung`. */
export function slugBase(artist: string, title: string): string {
  const slug = `${artist} ${title}`
    .normalize('NFKD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll('&', ' and ')
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .slice(0, MAX_LENGTH)
    .replace(/-+$/, '');
  return slug === '' ? 'review' : slug;
}

/** Whether `slug` is `base` or `base-<n>`. */
function belongsTo(slug: string, base: string): boolean {
  return slug === base || new RegExp(`^${base}-\\d+$`).test(slug);
}

/** Keeps `current` while it fits `base`, else the lowest free one: `base`, `base-2`, … */
export function uniqueSlug(base: string, current: string | null, taken: (slug: string) => boolean) {
  if (current !== null && belongsTo(current, base)) {
    return current;
  }
  if (!taken(base)) {
    return base;
  }
  let suffix = 2;
  while (taken(`${base}-${String(suffix)}`)) {
    suffix += 1;
  }
  return `${base}-${String(suffix)}`;
}
