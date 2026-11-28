import { useState } from 'react';
import type { AnalyzeResponse } from './types';
import { Home } from './pages/Home';
import { Workspace } from './pages/Workspace';

export function App() {
  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null);

  return analysis ? (
    <Workspace analysis={analysis} analysisId={analysis.id} onReset={() => setAnalysis(null)} />
  ) : (
    <Home onAnalyzed={setAnalysis} />
  );
}
