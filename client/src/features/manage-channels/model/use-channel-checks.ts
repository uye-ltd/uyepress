import { useState } from 'react';

import { TelegramNotConfiguredError } from '@/entities/channel';
import type { Channel } from '@/entities/channel';
import { getErrorMessage } from '@/shared/api';

import type { CheckOutcome } from './check-outcome';
import { useCheckChannel } from './use-channel-mutations';

interface Recorded {
  /** The chat the outcome belongs to; an edited chat ID makes it stale. */
  readonly chatId: string;
  readonly outcome: CheckOutcome;
}

/** Runs checks of channels and keeps the latest outcome of each, and whether Telegram is missing. */
export function useChannelChecks() {
  const check = useCheckChannel();
  const [outcomes, setOutcomes] = useState<Readonly<Record<string, Recorded>>>({});
  const [telegramMissing, setTelegramMissing] = useState(false);

  const runCheck = (channel: Channel): void => {
    check.mutateAsync(channel.id).then(
      (result) => {
        setTelegramMissing(false);
        setOutcomes((current) => ({
          ...current,
          [channel.id]: { chatId: channel.chat_id, outcome: result },
        }));
      },
      (error: unknown) => {
        const missing = error instanceof TelegramNotConfiguredError;
        setTelegramMissing(missing);
        setOutcomes((current) => ({
          ...current,
          [channel.id]: {
            chatId: channel.chat_id,
            outcome: {
              error: missing ? 'Telegram is not configured.' : getErrorMessage(error),
            },
          },
        }));
      },
    );
  };
  const outcomeOf = (channel: Channel): CheckOutcome | undefined => {
    const recorded = outcomes[channel.id];
    return recorded?.chatId === channel.chat_id ? recorded.outcome : undefined;
  };
  const isChecking = (channel: Channel): boolean =>
    check.isPending && check.variables === channel.id;

  return { outcomeOf, telegramMissing, runCheck, isChecking };
}
