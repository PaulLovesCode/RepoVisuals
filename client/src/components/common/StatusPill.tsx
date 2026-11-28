import type { ReactNode } from 'react';

export type PillTone = 'neutral' | 'detected' | 'inferred' | 'private' | 'public' | 'accent';

const tones: Record<PillTone, string> = {
  neutral: 'border-[#EAEAEA] bg-[#F7F6F3] text-[#787774]',
  detected: 'border-[#D5E6D3] bg-[#EDF3EC] text-[#346538]',
  inferred: 'border-[#F0E0B2] bg-[#FBF3DB] text-[#956400]',
  private: 'border-[#C5E3F6] bg-[#E1F3FE] text-[#1F6C9F]',
  public: 'border-[#EAEAEA] bg-[#F7F6F3] text-[#787774]',
  accent: 'border-[#EAEAEA] bg-[#111111] text-white',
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
      className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium uppercase leading-none tracking-[0.05em] ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
