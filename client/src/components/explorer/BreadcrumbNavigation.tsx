import { Icon } from '../common/Icons';

export interface Crumb {
  label: string;
  nodeId?: string;
}

interface BreadcrumbNavigationProps {
  crumbs: Crumb[];
  onCrumb: (index: number) => void;
}

export function BreadcrumbNavigation({ crumbs, onCrumb }: BreadcrumbNavigationProps) {
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 overflow-hidden text-xs">
      {crumbs.map((crumb, index) => (
        <span key={`${crumb.label}-${index}`} className="flex min-w-0 items-center gap-1">
          {index > 0 && <Icon name="chevronRight" className="h-3 w-3 shrink-0 text-ink-500" />}
          {index === crumbs.length - 1 ? (
            <span className="truncate font-mono text-[11px] text-slate-300" title={crumb.label}>{crumb.label}</span>
          ) : (
            <button
              type="button"
              onClick={() => onCrumb(index)}
              className="max-w-[180px] truncate font-mono text-[11px] text-slate-500 hover:text-accent-soft"
              title={crumb.label}
            >
              {crumb.label}
            </button>
          )}
        </span>
      ))}
    </nav>
  );
}
