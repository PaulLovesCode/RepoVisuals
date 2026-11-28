import type { ArchitectureCategory } from '../types';

export const ACCENT = '#7c9cff';

/** Bright accents for nodes on the dark dependency canvas. */
export const categoryColor: Record<ArchitectureCategory, string> = {
  frontend: '#38bdf8',
  backend: '#34d399',
  api: '#a78bfa',
  database: '#fbbf24',
  authentication: '#fb7185',
  middleware: '#22d3ee',
  services: ACCENT,
  configuration: '#94a3b8',
  tests: '#2dd4bf',
  other: '#64748b',
};

/** Muted equivalents for the light paper canvas. */
export const categoryTint: Record<ArchitectureCategory, string> = {
  frontend: '#1F6C9F',
  backend: '#346538',
  api: '#6B4C9A',
  database: '#956400',
  authentication: '#9F2F2D',
  middleware: '#1F6C9F',
  services: '#4C6FFF',
  configuration: '#6B7280',
  tests: '#346538',
  other: '#6B7280',
};
