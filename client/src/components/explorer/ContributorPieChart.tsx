import { useMemo } from 'react';
import type { ContributorSummary } from '../../types';

export interface ContributorPieChartProps {
  contributors: ContributorSummary[];
  onSelectContributor: (contributor: ContributorSummary | null) => void;
  selectedLogin: string | null;
}

const SLICE_COLORS = [
  '#F43F5E', '#10B981', '#F59E0B', '#6366F1',
  '#8B5CF6', '#EC4899', '#14B8A6', '#F97316',
];

interface SliceData {
  contributor: ContributorSummary;
  value: number;
  percentage: number;
  color: string;
  startAngle: number;
  endAngle: number;
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
): string {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y} Z`;
}

function polarToCartesian(cx: number, cy: number, r: number, angle: number) {
  return {
    x: cx + r * Math.cos(angle),
    y: cy + r * Math.sin(angle),
  };
}

export function ContributorPieChart({
  contributors,
  onSelectContributor,
  selectedLogin,
}: ContributorPieChartProps) {
  const slices = useMemo<SliceData[]>(() => {
    if (contributors.length === 0) return [];
    const total = contributors.reduce(
      (sum, c) => sum + c.additions + c.deletions,
      0,
    );
    if (total === 0) return [];

    let currentAngle = -Math.PI / 2;
    return contributors.map((contributor, idx) => {
      const value = contributor.additions + contributor.deletions;
      const percentage = (value / total) * 100;
      const sweep = (value / total) * Math.PI * 2;
      const slice: SliceData = {
        contributor,
        value,
        percentage,
        color: SLICE_COLORS[idx % SLICE_COLORS.length]!,
        startAngle: currentAngle,
        endAngle: currentAngle + sweep,
      };
      currentAngle += sweep;
      return slice;
    });
  }, [contributors]);

  if (slices.length === 0) return null;

  const CX = 100;
  const CY = 100;
  const R = 80;
  const INNER_R = 44;

  function handleSliceClick(slice: SliceData) {
    if (selectedLogin === slice.contributor.login) {
      onSelectContributor(null);
    } else {
      onSelectContributor(slice.contributor);
    }
  }

  return (
    <div className="rounded-lg border border-[#EAEAEA] bg-[#FBFBFA] p-3">
      <h4 className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#787774]">
        Contribution breakdown
      </h4>

      <div className="flex items-start gap-3">
        <svg viewBox="0 0 200 200" className="h-32 w-32 shrink-0" aria-label="Contributor pie chart">
          {slices.map((slice) => {
            const isSelected = selectedLogin === slice.contributor.login;
            const midAngle = (slice.startAngle + slice.endAngle) / 2;
            const offset = isSelected ? 6 : 0;
            const tx = Math.cos(midAngle) * offset;
            const ty = Math.sin(midAngle) * offset;

            // Outer arc
            const outer = describeArc(CX, CY, R, slice.startAngle, slice.endAngle);
            // Inner cutout (donut)
            const inner = describeArc(CX, CY, INNER_R, slice.startAngle, slice.endAngle);

            return (
              <g
                key={slice.contributor.login}
                onClick={() => handleSliceClick(slice)}
                style={{ cursor: 'pointer', transform: `translate(${tx}px, ${ty}px)` }}
                role="button"
                aria-label={`${slice.contributor.login}: ${slice.percentage.toFixed(0)}%`}
              >
                <path
                  d={outer}
                  fill={slice.color}
                  stroke="#fff"
                  strokeWidth={2}
                  opacity={selectedLogin && !isSelected ? 0.4 : 1}
                  style={{ transition: 'opacity 180ms ease, transform 180ms ease' }}
                />
                <path
                  d={inner}
                  fill="#FBFBFA"
                  stroke="none"
                />
              </g>
            );
          })}
          {/* Center label */}
          <text
            x={CX}
            y={CY - 4}
            textAnchor="middle"
            className="fill-[#111111]"
            style={{ fontSize: '14px', fontWeight: 700, fontFamily: 'Inter, system-ui, sans-serif' }}
          >
            {slices.length}
          </text>
          <text
            x={CX}
            y={CY + 12}
            textAnchor="middle"
            className="fill-[#787774]"
            style={{ fontSize: '9px', fontWeight: 500, fontFamily: 'Inter, system-ui, sans-serif', textTransform: 'uppercase', letterSpacing: '0.08em' }}
          >
            authors
          </text>
        </svg>

        <div className="min-w-0 flex-1 space-y-1 pt-0.5">
          {slices.map((slice) => {
            const isSelected = selectedLogin === slice.contributor.login;
            return (
              <button
                key={slice.contributor.login}
                type="button"
                onClick={() => handleSliceClick(slice)}
                className={`flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left transition-colors ${
                  isSelected
                    ? 'bg-[#F7F6F3] ring-1 ring-[#DEE1E5]'
                    : 'hover:bg-[#F7F6F3]'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{
                    backgroundColor: slice.color,
                    opacity: selectedLogin && !isSelected ? 0.4 : 1,
                  }}
                />
                <span
                  className={`min-w-0 truncate text-[11px] ${
                    isSelected ? 'font-semibold text-[#111111]' : 'text-[#2F3437]'
                  }`}
                >
                  {slice.contributor.login}
                </span>
                <span className="ml-auto shrink-0 font-mono text-[10px] text-[#787774]">
                  {slice.percentage.toFixed(0)}%
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
