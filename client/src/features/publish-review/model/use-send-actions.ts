import { useState } from 'react';

import type { Channel } from '@/entities/channel';
import type { Review } from '@/entities/review';
import { useToast } from '@/shared/ui';
import type { ToastOptions } from '@/shared/ui';

import { rememberChannel } from './last-channel';
import { describePublishError, NOT_SAVED } from './publish-error';
import type { PublishErrorMessage } from './publish-error';
import { formatDateTime } from './schedule-time';
import { usePublishActions } from './use-publish-actions';

type Success = Omit<ToastOptions, 'type'>;

const postLink = (url: string | null | undefined, label = 'Open the post') =>
  url ? { link: { href: url, label } } : {};

/**
 * Publishing actions that first save pending edits, then send and report success with a toast.
 * Each resolves to the failure to show, or `undefined` on success.
 */
export function useSendActions(review: Review, saveDraft: () => Promise<boolean>) {
  const actions = usePublishActions(review.id);
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const send = async (
    action: string,
    request: () => Promise<Success>,
  ): Promise<PublishErrorMessage | undefined> => {
    setBusy(true);
    try {
      if (!(await saveDraft())) {
        return NOT_SAVED;
      }
      toast.show({ ...(await request()), type: 'success' });
      return undefined;
    } catch (error) {
      return describePublishError(error, action);
    } finally {
      setBusy(false);
    }
  };

  const published = (next: Review): Success => ({
    title: `Published to ${next.publication?.channel_title ?? 'the channel'}`,
    ...postLink(next.publication?.message_url),
  });

  return {
    busy,
    publish: (channel: Channel, silent: boolean) =>
      send('publish', async () => {
        const next = await actions.publish.mutateAsync({ channelId: channel.id, silent });
        rememberChannel('publish', channel.id);
        return published(next);
      }),
    /** Publishes a scheduled or missed review to the channel it was scheduled for. */
    publishScheduled: (channelId: string, silent: boolean) =>
      send('publish', async () =>
        published(await actions.publish.mutateAsync({ channelId, silent })),
      ),
    schedule: (channel: Channel, silent: boolean, at: string) =>
      send('schedule', async () => {
        await actions.schedule.mutateAsync({ channelId: channel.id, silent, at });
        rememberChannel('publish', channel.id);
        return {
          title: `Scheduled for ${formatDateTime(at)}`,
          description: `The post goes to ${channel.title}.`,
        };
      }),
    unschedule: () =>
      send('cancel the schedule', async () => {
        await actions.unschedule.mutateAsync();
        return { title: 'The review is a draft again' };
      }),
    updatePost: () =>
      send('update the post', async () => {
        const next = await actions.updatePost.mutateAsync();
        return { title: 'The post is updated', ...postLink(next.publication?.message_url) };
      }),
    testSend: (channel: Channel) =>
      send('send the test', async () => {
        const publication = await actions.testSend.mutateAsync(channel.id);
        rememberChannel('test', channel.id);
        return {
          title: `Test sent to ${channel.title}`,
          ...postLink(publication.message_url, 'Open the message'),
        };
      }),
  };
}

/** Publishing actions returned by `useSendActions`. */
export type SendActions = ReturnType<typeof useSendActions>;
