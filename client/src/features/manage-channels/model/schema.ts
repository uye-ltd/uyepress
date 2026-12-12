import * as z from 'zod';

import { CHAT_ID_RULE, isChatId } from '@/entities/channel';

/** Longest channel title accepted in the form. */
const TITLE_MAX_LENGTH = 100;

/** Validation of the channel form. */
export const channelSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Enter a title')
    .max(TITLE_MAX_LENGTH, `Keep the title under ${String(TITLE_MAX_LENGTH)} characters`),
  chat_id: z.string().trim().refine(isChatId, `Enter ${CHAT_ID_RULE}`),
  is_test: z.boolean(),
});
