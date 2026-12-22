import { Skeleton } from '@/components/ui/skeleton';

export default function DashboardLoading() {
  return (
    <div className="page">
      <Skeleton className="h-14 w-72" />
      <Skeleton className="h-28" />
      <Skeleton className="h-64" />
    </div>
  );
}
