import type { ReactNode } from 'react';

import { SourceList } from '@/entities/dossier';
import type { AdapterError, Credit, Link, Metric, Relation, ReviewLink } from '@/entities/dossier';
import { Badge } from '@/shared/ui';

import { formatNumber, humanize } from '../lib/format';

import styles from './reference-panel.module.css';

function Empty({ what }: { readonly what: string }): ReactNode {
  return <p className={styles.empty}>No {what}.</p>;
}

function External({
  url,
  children,
}: {
  readonly url: string | null | undefined;
  readonly children: ReactNode;
}): ReactNode {
  return url === null || url === undefined ? (
    children
  ) : (
    <a href={url} target="_blank" rel="noreferrer" className={styles.link}>
      {children}
    </a>
  );
}

/** People and groups with their roles. */
export function CreditsList({ credits }: { readonly credits: readonly Credit[] }): ReactNode {
  if (credits.length === 0) {
    return <Empty what="credits" />;
  }
  return (
    <ul className={styles.rows}>
      {credits.map((credit, index) => (
        <li key={`${credit.name}-${credit.role}-${String(index)}`} className={styles.row}>
          <span className={styles.strong}>{credit.name}</span>
          <span className={styles.muted}>
            {credit.role}
            {credit.detail === null || credit.detail === undefined ? '' : ` · ${credit.detail}`}
          </span>
          <SourceList sources={credit.sources} />
        </li>
      ))}
    </ul>
  );
}

/** Counts and scores, one per source. */
export function MetricsList({ metrics }: { readonly metrics: readonly Metric[] }): ReactNode {
  if (metrics.length === 0) {
    return <Empty what="metrics" />;
  }
  return (
    <ul className={styles.rows}>
      {metrics.map((metric, index) => (
        <li key={`${metric.kind}-${String(index)}`} className={styles.row}>
          <span className={styles.strong}>
            {formatNumber(metric.value)}
            {metric.scale === null || metric.scale === undefined
              ? ''
              : ` / ${formatNumber(metric.scale)}`}
          </span>
          <span className={styles.muted}>
            {humanize(metric.kind)} · {humanize(metric.scope)}
          </span>
          <SourceList sources={metric.sources} />
        </li>
      ))}
    </ul>
  );
}

/** Entities the record is connected to. */
export function RelationsList({
  relations,
}: {
  readonly relations: readonly Relation[];
}): ReactNode {
  if (relations.length === 0) {
    return <Empty what="relations" />;
  }
  return (
    <ul className={styles.rows}>
      {relations.map((relation, index) => (
        <li
          key={`${relation.kind}-${relation.target.name}-${String(index)}`}
          className={styles.row}
        >
          <Badge>{humanize(relation.kind)}</Badge>
          <span className={styles.strong}>
            <External url={relation.target.url}>
              {relation.target.artist === null || relation.target.artist === undefined
                ? ''
                : `${relation.target.artist} — `}
              {relation.target.name}
            </External>
          </span>
          <span className={styles.muted}>
            {humanize(relation.target.type)}
            {relation.target.date === null || relation.target.date === undefined
              ? ''
              : `, ${relation.target.date}`}
          </span>
          <SourceList sources={relation.sources} />
        </li>
      ))}
    </ul>
  );
}

/** Pages with reviews of the record. */
export function ReviewLinksList({ links }: { readonly links: readonly ReviewLink[] }): ReactNode {
  if (links.length === 0) {
    return <Empty what="review links" />;
  }
  return (
    <ul className={styles.rows}>
      {links.map((link) => (
        <li key={link.url} className={styles.row}>
          <External url={link.url}>{link.publication ?? link.url}</External>
          <SourceList sources={link.sources} />
        </li>
      ))}
    </ul>
  );
}

/** Pages of the record and its artist on services. */
export function LinksList({ links }: { readonly links: readonly Link[] }): ReactNode {
  if (links.length === 0) {
    return <Empty what="links" />;
  }
  return (
    <ul className={styles.rows}>
      {links.map((link) => (
        <li key={link.url} className={styles.row}>
          <span className={styles.strong}>
            <External url={link.url}>{humanize(link.service)}</External>
          </span>
          <span className={styles.muted}>{humanize(link.target)}</span>
          <SourceList sources={link.sources} />
        </li>
      ))}
    </ul>
  );
}

/** Sources that did not answer or answered in part, and why. */
export function ErrorsList({ errors }: { readonly errors: readonly AdapterError[] }): ReactNode {
  if (errors.length === 0) {
    return <p className={styles.empty}>Every source answered.</p>;
  }
  return (
    <ul className={styles.rows}>
      {errors.map((error, index) => (
        <li key={`${error.source}-${String(index)}`} className={styles.row}>
          <span className={styles.strong}>
            <External url={error.url}>{error.source}</External>
          </span>
          <Badge tone={error.kind === 'failed' || error.kind === 'timeout' ? 'danger' : 'warning'}>
            {humanize(error.kind)}
          </Badge>
          <span className={styles.muted}>{error.reason}</span>
        </li>
      ))}
    </ul>
  );
}
