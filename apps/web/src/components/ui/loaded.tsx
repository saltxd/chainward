import type { ReactNode } from 'react';
import { ErrorBanner } from './error-banner';
import { Skeleton } from './skeleton';

interface Source<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

interface LoadedProps<T> {
  /** What useApi returned. */
  from: Source<T>;
  /** Said only when an answer came and there was nothing in it. */
  empty: ReactNode;
  /** An empty list when not given. */
  isEmpty?: (data: T) => boolean;
  /** Height of the placeholder. */
  wait?: string;
  children: (data: T) => ReactNode;
}

/**
 * One part of a page that loads by itself. "Not here yet", "did not load" and
 * "there is nothing" are three different things: "Nothing moved" may only be said
 * when the answer was nothing, never because no answer came.
 */
export function Loaded<T>({ from, empty, isEmpty, wait = 'h-40', children }: LoadedProps<T>) {
  const { data, loading, error, refetch } = from;
  const nothing = data === null || (isEmpty ? isEmpty(data) : Array.isArray(data) && data.length === 0);
  if (!nothing) return <>{children(data)}</>;
  if (loading) return <Skeleton className={wait} />;
  if (error) return <ErrorBanner message="This part did not load." onRetry={refetch} />;
  return <>{empty}</>;
}
