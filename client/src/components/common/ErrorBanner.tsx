import { Icon } from './Icons';

interface ErrorBannerProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  onDismiss?: () => void;
  className?: string;
}

export function ErrorBanner({
  title = 'Something went wrong',
  message,
  onRetry,
  onDismiss,
  className = '',
}: ErrorBannerProps) {
  return (
    <div
      role="alert"
      className={`flex items-start gap-3 rounded-md border border-[#F5C6C7] bg-[#FDEBEC] px-3.5 py-2.5 text-sm text-[#9F2F2D] ${className}`}
    >
      <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-[#9F2F2D]" />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-[#9F2F2D]">{title}</p>
        <p className="mt-0.5 break-words text-xs text-[#9F2F2D]/85">{message}</p>
      </div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="shrink-0 text-xs font-medium text-[#9F2F2D] underline underline-offset-2 hover:opacity-80">
          Retry
        </button>
      )}
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Dismiss error" className="shrink-0 text-[#9F2F2D]/70 hover:text-[#9F2F2D]">
          <Icon name="close" className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
