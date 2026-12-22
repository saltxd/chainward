'use client';

import dynamic from 'next/dynamic';
import { Sidebar, MobileDrawer, useMobileSidebar } from '@/components/layout/sidebar';
import { Header } from '@/components/layout/header';
import { ToastProvider } from '@/components/ui/toast';
import '@/styles/app.css';

const Web3Provider = dynamic(
  () => import('@/providers/web3-provider').then((mod) => mod.Web3Provider),
  { ssr: false },
);

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { open, toggle, close } = useMobileSidebar();

  return (
    <Web3Provider>
      <ToastProvider>
        <div className="app">
          <Header open={open} onMenuToggle={toggle} />
          <Sidebar />
          <MobileDrawer open={open} onClose={close} />
          <main className="app-main">{children}</main>
        </div>
      </ToastProvider>
    </Web3Provider>
  );
}
