import { useState } from 'react';

import { TelegramNotConfiguredError } from '@/entities/channel';
import type { Channel } from '@/entities/channel';
import { getErrorMessage } from '@/shared/api';

import type { CheckOutcome } from './check-outcome';
import { useCheckChannel } from './use-channel-mutations';

/** Runs checks of channels and keeps the latest outcome of each, and whether Telegram is missing. */
export function useChannelChecks() {
  const check = useCheckChannel();
  const [outcomes, setOutcomes] = useState<Readonly<Record<string, CheckOutcome>>>({});
  const [telegramMissing, setTelegramMissing] = useState(false);

  const runCheck = (channel: Channel): void => {
    check.mutateAsync(channel.id).then(
      (result) => {
        setTelegramMissing(false);
        setOutcomes((current) => ({ ...current, [channel.id]: result }));
      },
      (error: unknown) => {
        const missing = error instanceof TelegramNotConfiguredError;
        setTelegramMissing(missing);
        setOutcomes((current) => ({
          ...current,
          [channel.id]: { error: missing ? 'Telegram is not configured.' : getErrorMessage(error) },
        }));
      },
    );
  };
  const isChecking = (channel: Channel): boolean =>
    check.isPending && check.variables === channel.id;

  return { outcomes, telegramMissing, runCheck, isChecking };
}
