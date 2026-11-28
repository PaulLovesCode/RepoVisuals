import { useCallback, useEffect, useState } from 'react';
import { Spinner } from './components/common/Spinner';
import { getAnalysisRecord } from './services/api';
import type { AnalyzeResponse } from './types';
import { Home } from './pages/Home';
import { Workspace } from './pages/Workspace';

function setAnalysisQuery(id?: string): void {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set('analysis', id);
  else url.searchParams.delete('analysis');
  window.history.replaceState({}, '', url);
}

export function App() {
  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null);
  const [hydrating, setHydrating] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const openAnalysis = useCallback(async (id: string) => {
    setLoadError(null);
    try {
      const record = await getAnalysisRecord(id);
      setAnalysis(record);
      // Private IDs are bearer capabilities: never put one in a shareable URL.
      setAnalysisQuery(record.summary.repository.isPrivate ? undefined : record.id);
    } catch (caught) {
      setAnalysis(null);
      setAnalysisQuery();
      setLoadError(caught instanceof Error ? caught.message : 'Could not open that analysis.');
    } finally {
      setHydrating(false);
    }
  }, []);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('analysis');
    if (id) void openAnalysis(id);
    else setHydrating(false);
  }, [openAnalysis]);

  function handleAnalyzed(response: AnalyzeResponse) {
    setLoadError(null);
    setAnalysis(response);
    setAnalysisQuery(response.summary.repository.isPrivate ? undefined : response.id);
  }

  function handleReset() {
    setAnalysis(null);
    setLoadError(null);
    setAnalysisQuery();
  }

  if (hydrating) {
    return (
      <div className="flex h-full items-center justify-center gap-2 bg-ink-950 text-sm text-slate-400">
        <Spinner className="h-4 w-4" /> Opening saved analysis…
      </div>
    );
  }

  return analysis ? (
    <Workspace analysis={analysis} analysisId={analysis.id} onReset={handleReset} />
  ) : (
    <Home notice={loadError} onAnalyzed={handleAnalyzed} onOpenAnalysis={(id) => void openAnalysis(id)} />
  );
}
