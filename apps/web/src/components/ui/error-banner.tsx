interface ErrorBannerProps {
  message: string;
  onRetry?: () => void;
}

export function ErrorBanner({ message, onRetry }: ErrorBannerProps) {
  return (
    <div className="notice" role="alert">
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="text-btn" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}
