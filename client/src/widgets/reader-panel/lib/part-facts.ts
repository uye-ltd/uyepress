import type { Provenance } from '@/entities/dossier';

interface SourcedFact {
  readonly sources: readonly Provenance[];
}

interface MergedFact<T extends SourcedFact> {
  readonly fact: T;
  readonly evidence: Map<string, Provenance>;
  readonly sourcesByPart: Map<number, Set<string>>;
}

/** Merge duplicates while counting the same source independently for different releases. */
export function mergePartFacts<T extends SourcedFact>(
  parts: readonly (readonly T[])[],
  keyOf: (fact: T) => string,
): { readonly facts: T[]; readonly count: (fact: T) => number } {
  const merged = new Map<string, MergedFact<T>>();
  parts.forEach((facts, partIndex) => {
    for (const fact of facts) {
      const key = keyOf(fact);
      const entry: MergedFact<T> = merged.get(key) ?? {
        fact,
        evidence: new Map(),
        sourcesByPart: new Map(),
      };
      merged.set(key, entry);
      const sources = entry.sourcesByPart.get(partIndex) ?? new Set<string>();
      entry.sourcesByPart.set(partIndex, sources);
      for (const source of fact.sources) {
        sources.add(source.source);
        entry.evidence.set(JSON.stringify([source.source, source.url]), source);
      }
    }
  });
  return {
    facts: [...merged.values()].map(({ fact, evidence }) => ({
      ...fact,
      sources: [...evidence.values()],
    })),
    count: (fact) =>
      [...(merged.get(keyOf(fact))?.sourcesByPart.values() ?? [])].reduce(
        (total, sources) => total + sources.size,
        0,
      ),
  };
}
