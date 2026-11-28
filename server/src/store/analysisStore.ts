import type { StoredAnalysis } from '../types/app.types';

/** Only the 20 most recent analyses are kept in memory. */
export const MAX_ANALYSES = 20;

const analyses = new Map<string, StoredAnalysis>();

export function saveAnalysis(analysis: StoredAnalysis): void {
  if (analyses.has(analysis.id)) analyses.delete(analysis.id);
  analyses.set(analysis.id, analysis);

  while (analyses.size > MAX_ANALYSES) {
    const oldest = analyses.keys().next();
    if (oldest.done) break;
    analyses.delete(oldest.value);
  }
}

export function getAnalysis(id: string): StoredAnalysis | undefined {
  return analyses.get(id);
}

export function deleteAnalysis(id: string): boolean {
  return analyses.delete(id);
}

export function listAnalyses(): StoredAnalysis[] {
  return [...analyses.values()];
}
