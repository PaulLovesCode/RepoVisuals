interface SpinnerProps {
  className?: string;
  label?: string;
}

export function Spinner({ className = 'h-4 w-4', label = 'Loading' }: SpinnerProps) {
  return (
    <span
      role="status"
      aria-label={label}
      className={`inline-block shrink-0 animate-spin rounded-full border-2 border-ink-600 border-t-accent ${className}`}
    />
  );
}
