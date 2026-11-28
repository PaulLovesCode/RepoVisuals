import type { ReactNode } from 'react';

export type PillTone = 'neutral' | 'detected' | 'inferred' | 'private' | 'public' | 'accent';

const tones: Record<PillTone, string> = {
  neutral: 'border-ink-600 bg-ink-800 text-slate-400',
  detected: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  inferred: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  private: 'border-accent/30 bg-accent/10 text-accent-soft',
  public: 'border-ink-600 bg-ink-800 text-slate-400',
  accent: 'border-accent/40 bg-accent/10 text-accent-soft',
};

interface StatusPillProps {
  tone?: PillTone;
  children: ReactNode;
  title?: string;
  className?: string;
}

export function StatusPill({ tone = 'neutral', children, title, className = '' }: StatusPillProps) {
  return (
    <span
      title={title}
      className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase leading-none tracking-wider ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
