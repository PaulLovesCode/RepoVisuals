import { useState, type FormEvent } from 'react';
import { askCodebase } from '../../services/api';
import type { AskCodebaseCitation, AskCodebaseResponse } from '../../types';
import { ErrorBanner } from '../common/ErrorBanner';
import { Icon } from '../common/Icons';
import { Spinner } from '../common/Spinner';

export interface AskCodebasePanelProps {
  analysisId: string;
  onHighlightNodes: (nodeIds: string[]) => void;
  onSelectFile: (path: string) => void;
  onClose: () => void;
}

const STARTER_PROMPTS = [
  'Where is auth handled?',
  'How does a request flow end-to-end?',
  'What are the main entry points?',
] as const;

export function AskCodebasePanel({
  analysisId,
  onHighlightNodes,
  onSelectFile,
  onClose,
}: AskCodebasePanelProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<AskCodebaseResponse | null>(null);

  async function submitQuestion(rawQuestion: string) {
    const trimmed = rawQuestion.trim();
    if (!trimmed || loading) return;

    setQuestion(trimmed);
    setLoading(true);
    setError(null);
    try {
      const result = await askCodebase(analysisId, trimmed);
      setResponse(result);
      if (result.highlightedNodeIds.length > 0) {
        onHighlightNodes(result.highlightedNodeIds);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to answer question.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitQuestion(question);
  }

  function handleCitationClick(citation: AskCodebaseCitation) {
    if (citation.nodeId) {
      onHighlightNodes([citation.nodeId]);
    }
    onSelectFile(citation.path);
  }

  return (
    <aside
      aria-label="Ask the codebase"
      className="flex h-full w-full shrink-0 flex-col border-l border-[#EAEAEA] bg-white lg:w-[390px]"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#EAEAEA] px-4 py-3">
        <div className="min-w-0">
          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#787774]">
            Evidence-grounded Q&amp;A
          </div>
          <h2 className="truncate text-[14px] font-semibold text-[#111111]">
            Ask Codebase
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Ask Codebase panel"
          title="Close Ask Codebase panel"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#EAEAEA] text-[#787774] transition-colors hover:bg-[#F7F6F3] hover:text-[#111111]"
        >
          <Icon name="close" className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="shrink-0 space-y-2.5 border-b border-[#EAEAEA] bg-[#F7F6F3]/60 px-4 py-3">
        <div className="flex flex-wrap gap-1.5">
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={loading}
              onClick={() => void submitQuestion(prompt)}
              className="rounded-full border border-[#DEE1E5] bg-white px-2.5 py-1 text-[11px] text-[#1F2328] transition-colors hover:border-[#111111]/40 hover:bg-[#F7F6F3] disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask how this codebase works…"
            aria-label="Ask a question about the codebase"
            className="min-w-0 flex-1 rounded-md border border-[#DEE1E5] bg-white px-2.5 py-1.5 text-[12px] text-[#111111] placeholder:text-[#787774]/70 focus:border-[#111111] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#111111] px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-[#2F3437] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? <Spinner className="h-3.5 w-3.5" /> : <Icon name="search" className="h-3.5 w-3.5" />}
            Ask
          </button>
        </form>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {error && <ErrorBanner title="Question failed" message={error} className="mb-3 text-xs" />}

        {loading && !response && (
          <div className="flex items-center gap-2 py-4 text-[12px] text-[#787774]">
            <Spinner className="h-4 w-4" />
            Searching files and architecture graph…
          </div>
        )}

        {!loading && !error && !response && (
          <div className="rounded-lg border border-dashed border-[#DEE1E5] bg-[#F7F6F3]/60 p-4 text-[12px] leading-relaxed text-[#787774]">
            Pick a starter prompt or ask any question about this repository. Answers are grounded in the analyzed files and diagram blocks, with clickable citations.
          </div>
        )}

        {response && (
          <div className="space-y-3">
            <div className="rounded-lg border border-[#EAEAEA] bg-[#FBFBFA] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[11px] font-medium text-[#787774]">
                  {response.question}
                </span>
                <span
                  className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase ${
                    response.source === 'gemini'
                      ? 'border-sky-200 bg-sky-50 text-sky-700'
                      : 'border-[#DEE1E5] bg-white text-[#787774]'
                  }`}
                >
                  {response.source === 'gemini' ? 'AI' : 'Static'}
                </span>
              </div>

              <p className="mt-2 whitespace-pre-line text-[13px] leading-relaxed text-[#1F2328]">
                {response.answer}
              </p>
            </div>

            {response.citations.length > 0 && (
              <div>
                <div className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#787774]">
                  Citations · {response.citations.length}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {response.citations.map((citation, idx) => (
                    <button
                      key={`${citation.path}-${citation.nodeId ?? idx}`}
                      type="button"
                      onClick={() => handleCitationClick(citation)}
                      title={citation.reason ? `${citation.path} — ${citation.reason}` : citation.path}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-2 py-1 text-left transition-colors hover:border-[#DEE1E5] hover:bg-[#F7F6F3]"
                    >
                      <Icon name="file" className="h-3 w-3 shrink-0 text-[#787774]" />
                      <span className="truncate font-mono text-[11px] text-[#111111]">
                        {citation.path}
                      </span>
                      {citation.nodeId && (
                        <span className="shrink-0 rounded bg-[#F7F6F3] px-1 py-0.5 font-mono text-[9px] text-[#787774]">
                          {citation.nodeId}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
