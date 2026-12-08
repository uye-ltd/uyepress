import { useMutation, useQueryClient } from '@tanstack/react-query';

import { channelKeys, useChannelRepository } from '@/entities/channel';
import type { Channel, ChannelInput } from '@/entities/channel';

/** Creates a channel, or updates `channel` when given. */
export function useSaveChannel(channel?: Channel) {
  const repository = useChannelRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ChannelInput) =>
      channel === undefined ? repository.create(input) : repository.update(channel.id, input),
    onSettled: () => queryClient.invalidateQueries({ queryKey: channelKeys.all }),
  });
}

/** Deletes a channel; its past posts stay published. */
export function useDeleteChannel() {
  const repository = useChannelRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => repository.remove(id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: channelKeys.all }),
  });
}

/** Moves a channel one place up or down by renumbering the positions that change. */
export function useMoveChannel() {
  const repository = useChannelRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      channels,
      index,
      offset,
    }: {
      channels: readonly Channel[];
      index: number;
      offset: -1 | 1;
    }) => {
      const order = [...channels];
      const [moved] = order.splice(index, 1);
      if (moved === undefined) {
        return;
      }
      order.splice(index + offset, 0, moved);
      await Promise.all(
        order.flatMap((channel, position) =>
          channel.position === position ? [] : [repository.update(channel.id, { position })],
        ),
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: channelKeys.all }),
  });
}

/** Asks Telegram whether the bot can post to a channel. */
export function useCheckChannel() {
  const repository = useChannelRepository();
  return useMutation({ mutationFn: (id: string) => repository.check(id) });
}
