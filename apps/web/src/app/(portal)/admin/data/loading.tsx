import { Skeleton } from "@/components/ui/skeleton";

/** Data management skeleton (search + index table). */
export default function AdminDataLoading() {
  return (
    <div className="page">
      <div className="space-y-2">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="h-10 max-w-xl rounded-lg" />
      <div className="space-y-2">
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <Skeleton key={i} className="h-12 rounded-lg" />
        ))}
      </div>
    </div>
  );
}
