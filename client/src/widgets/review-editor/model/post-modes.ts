import type { PostMode } from '@/entities/review';

/** Post formats Telegram offers, with the limit each one carries. */
export const POST_MODES = [
  {
    value: 'caption',
    label: 'Photo + caption',
    description: 'Cover photo with a caption up to 1024 characters',
  },
  {
    value: 'text',
    label: 'Text',
    description: 'Text up to 4096 characters with the cover as a link preview',
  },
] as const satisfies readonly { value: PostMode; label: string; description: string }[];
