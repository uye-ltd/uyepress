import type { ReactNode } from 'react';

import { FactList } from '@/entities/dossier';
import type { Dossier } from '@/entities/dossier';

import { Discrepancies } from './discrepancies';
import { ExternalIds } from './external-ids';
import { IdentityFacts } from './identity-facts';

import styles from './reference-panel.module.css';

/** Identity of the record: names, date, labels, disagreements between sources, and external IDs. */
export function OverviewTab({ dossier }: { readonly dossier: Dossier }): ReactNode {
  const { identity } = dossier;
  return (
    <div className={styles.stack}>
      <FactList>
        <IdentityFacts identity={identity} />
      </FactList>
      <Discrepancies items={identity.discrepancies ?? []} />
      <ExternalIds items={identity.external_ids ?? []} />
    </div>
  );
}
