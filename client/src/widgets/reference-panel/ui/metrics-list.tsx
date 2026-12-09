import type { ReactNode } from 'react';

import { FactList, FactRow, SourceList } from '@/entities/dossier';
import type { Metric } from '@/entities/dossier';

import { formatNumber, humanize } from '../lib/format';

import { Empty } from './empty';

/** Counts and scores, one per source. */
export function MetricsList({ metrics }: { readonly metrics: readonly Metric[] }): ReactNode {
  if (metrics.length === 0) {
    return <Empty>No metrics.</Empty>;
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
