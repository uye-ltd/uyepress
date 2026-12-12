import type { ReactNode } from 'react';

import { EmptyNote, FactList, FactRow, humanize, SourceList } from '@/entities/dossier';
import type { Metric } from '@/entities/dossier';

import { formatNumber } from '../lib/format';

/** Counts and scores, one per source. */
export function MetricsList({ metrics }: { readonly metrics: readonly Metric[] }): ReactNode {
  if (metrics.length === 0) {
    return <EmptyNote>No metrics.</EmptyNote>;
  }
  return (
    <FactList>
      {metrics.map((metric, index) => (
        <FactRow
          key={`${metric.kind}-${String(index)}`}
          label={humanize(metric.kind)}
          note={humanize(metric.scope)}
          detail={<SourceList sources={metric.sources} />}
        >
          {formatNumber(metric.value)}
          {metric.scale === null || metric.scale === undefined
            ? ''
            : ` / ${formatNumber(metric.scale)}`}
        </FactRow>
      ))}
    </FactList>
  );
}
