import { useMemo, useState } from 'react';
import { Icon } from '../common/Icons';
import type { DiagramNode, DiagramStep, RepoDiagram } from '../../types';

interface WalkthroughPanelProps {
  diagram: RepoDiagram;
  activeStepIndex: number | null;
  onSelectStep: (index: number | null) => void;
  onInspectNode: (node: DiagramNode) => void;
  onClose: () => void;
}

/** Build fallback steps if an older stored analysis has no `walkthrough` field. */
function fallbackSteps(diagram: RepoDiagram): DiagramStep[] {
  return diagram.nodes.slice(0, 7).map((node, index) => ({
    id: `fallback-${node.id}`,
    title: node.label,
    explanation: node.description || node.tagline || `Represents ${node.label} in the repository.`,
    nodeIds: [node.id],
    ...(index < Math.min(diagram.nodes.length, 7) - 1 ? { nextLabel: 'connects to' } : {}),
  }));
}

function buildMarkdownGuide(diagram: RepoDiagram, steps: DiagramStep[]): string {
  const { owner, name, branch, url } = diagram.repository;
  const overview = diagram.overview?.trim() || diagram.summary;
  const lines = [
    `# ${owner}/${name} (${branch})`,
    '',
    `Source: ${url}`,
    '',
    '## What this repository does',
    overview,
    '',
    '## How it works (step by step)',
  ];

  steps.forEach((step, index) => {
    lines.push(`${index + 1}. **${step.title}** — ${step.explanation}`);
    if (step.nextLabel && index < steps.length - 1) {
      lines.push(`   ↓ *${step.nextLabel}*`);
    }
  });

  if (diagram.nodes.length > 0) {
    lines.push('', '## Key building blocks');
    for (const node of diagram.nodes) {
      const desc = node.description || node.tagline || '';
      lines.push(`- **${node.label}**${desc ? `: ${desc}` : ''}`);
    }
  }

  return lines.join('\n');
}

export function WalkthroughPanel({
  diagram,
  activeStepIndex,
  onSelectStep,
  onInspectNode,
  onClose,
}: WalkthroughPanelProps) {
  const [copied, setCopied] = useState(false);

  const nodesById = useMemo(
    () => new Map(diagram.nodes.map((node) => [node.id, node])),
    [diagram.nodes],
  );

  const steps = useMemo(
    () => (diagram.walkthrough && diagram.walkthrough.length > 0 ? diagram.walkthrough : fallbackSteps(diagram)),
    [diagram],
  );

  const overviewText = diagram.overview?.trim() || diagram.summary;

  async function copyGuide() {
    try {
      await navigator.clipboard.writeText(buildMarkdownGuide(diagram, steps));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted contexts; ignore silently.
    }
  }

  const goStep = (delta: number) => {
    if (steps.length === 0) return;
    if (activeStepIndex === null) {
      onSelectStep(delta > 0 ? 0 : steps.length - 1);
      return;
    }
    const next = activeStepIndex + delta;
    if (next >= 0 && next < steps.length) onSelectStep(next);
  };

  return (
    <aside
      aria-label="Plain-language repository guide"
      className="flex h-full w-full shrink-0 flex-col border-r border-[#EAEAEA] bg-white lg:w-[370px]"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#EAEAEA] px-4 py-3">
        <div className="min-w-0">
          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#787774]">
            Plain-language guide
          </div>
          <h2 className="truncate text-[14px] font-semibold text-[#111111]">
            How this repo works
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void copyGuide()}
            title="Copy plain-language explanation as Markdown for teammates"
            className="flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-[#FBFBFA] px-2.5 py-1 text-[11px] font-medium text-[#2F3437] transition-colors hover:bg-[#F7F6F3]"
          >
            <Icon name="copy" className="h-3 w-3 text-[#787774]" />
            {copied ? 'Copied!' : 'Copy guide'}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Hide guide"
            title="Hide guide"
            className="flex h-7 w-7 items-center justify-center rounded-md border border-[#EAEAEA] text-[#787774] transition-colors hover:bg-[#F7F6F3] hover:text-[#111111]"
          >
            <Icon name="close" className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3.5">
        {overviewText && (
          <section className="rounded-lg border border-[#EAEAEA] bg-[#FBFBFA] p-3.5">
            <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#787774]">
              Big picture
            </div>
            <p className="mt-1.5 text-[12.5px] leading-[1.65] text-[#2F3437]">
              {overviewText}
            </p>
          </section>
        )}

        <section className="mt-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#787774]">
              Step-by-step flow · {steps.length} steps
            </span>
            <div className="flex items-center gap-1">
              {activeStepIndex !== null && (
                <button
                  type="button"
                  onClick={() => onSelectStep(null)}
                  className="mr-1 text-[10px] font-medium text-[#787774] underline underline-offset-2 hover:text-[#111111]"
                >
                  Show all
                </button>
              )}
              <button
                type="button"
                onClick={() => goStep(-1)}
                disabled={steps.length === 0 || activeStepIndex === 0}
                aria-label="Previous step"
                className="rounded border border-[#EAEAEA] bg-white px-2 py-0.5 text-[11px] font-medium text-[#2F3437] hover:bg-[#F7F6F3] disabled:opacity-40"
              >
                Prev
              </button>
              <button
                type="button"
                onClick={() => goStep(1)}
                disabled={steps.length === 0 || activeStepIndex === steps.length - 1}
                aria-label="Next step"
                className="rounded border border-[#EAEAEA] bg-white px-2 py-0.5 text-[11px] font-medium text-[#2F3437] hover:bg-[#F7F6F3] disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>

          <div className="mt-2.5 flex flex-col">
            {steps.map((step, index) => {
              const isActive = activeStepIndex === index;
              const linkedNodes = step.nodeIds
                .map((id) => nodesById.get(id))
                .filter((node): node is DiagramNode => Boolean(node));

              return (
                <div key={step.id} className="flex flex-col">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectStep(isActive ? null : index)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onSelectStep(isActive ? null : index);
                      }
                    }}
                    className={`cursor-pointer rounded-lg border p-3 transition-all ${
                      isActive
                        ? 'border-[#3B82F6] bg-[#EFF6FF]/60 shadow-[0_2px_10px_rgba(59,130,246,0.1)]'
                        : 'border-[#EAEAEA] bg-white hover:border-[#D4D3CF] hover:bg-[#FBFBFA]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <span
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-semibold ${
                          isActive
                            ? 'bg-[#2563EB] text-white'
                            : 'bg-[#F7F6F3] text-[#5E6570]'
                        }`}
                      >
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-[13px] font-semibold leading-snug text-[#111111]">
                          {step.title}
                        </h3>
                        <p className="mt-1 text-[12px] leading-[1.6] text-[#2F3437]">
                          {step.explanation}
                        </p>
                        {linkedNodes.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {linkedNodes.map((node) => (
                              <button
                                key={node.id}
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onSelectStep(index);
                                  onInspectNode(node);
                                }}
                                title={`Inspect code & files in "${node.label}"`}
                                className="inline-flex items-center gap-1 rounded border border-[#DEE1E5] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#2F3437] transition-colors hover:border-[#111111] hover:text-[#111111]"
                              >
                                <Icon name="layers" className="h-2.5 w-2.5 text-[#787774]" />
                                {node.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {index < steps.length - 1 && (
                    <div className="flex items-center gap-2 py-1.5 pl-4 text-[11px] text-[#787774]">
                      <span className="h-4 w-px bg-[#D4D3CF]" aria-hidden="true" />
                      <span className="font-mono text-[10px] text-[#5E6570]">
                        ↓ {step.nextLabel || 'then'}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </aside>
  );
}
