import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { ChannelRepositoryProvider } from '@/entities/channel';
import { CoverRepositoryProvider } from '@/entities/cover';
import { DossierRepositoryProvider } from '@/entities/dossier';
import { ReviewRepositoryProvider } from '@/entities/review';
import { LoggerProvider } from '@/shared/lib/logger';
import { ToastProvider, TooltipProvider } from '@/shared/ui';

import type { AppDependencies } from './dependencies';

/** Provides application dependencies to the component tree. */
export function AppProviders({
  dependencies,
  children,
}: {
  readonly dependencies: AppDependencies;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <QueryClientProvider client={dependencies.queryClient}>
      <LoggerProvider value={dependencies.logger}>
        <ReviewRepositoryProvider value={dependencies.reviewRepository}>
          <DossierRepositoryProvider value={dependencies.dossierRepository}>
            <CoverRepositoryProvider value={dependencies.coverRepository}>
              <ChannelRepositoryProvider value={dependencies.channelRepository}>
                <TooltipProvider>
                  <ToastProvider>{children}</ToastProvider>
                </TooltipProvider>
              </ChannelRepositoryProvider>
            </CoverRepositoryProvider>
          </DossierRepositoryProvider>
        </ReviewRepositoryProvider>
      </LoggerProvider>
    </QueryClientProvider>
  );
}
