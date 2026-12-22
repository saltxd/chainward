import { ReactNode } from 'react';

export function PageShell({ children }: { children: ReactNode }) {
  return <div style={{ minHeight: '100vh' }}>{children}</div>;
}
