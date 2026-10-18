import { Skeleton } from "@/components/ui/skeleton";

/** Conversation thread skeleton. */
export default function ConversationLoading() {
  return (
    <div className="page">
      <Skeleton className="h-8 w-2/3 max-w-md" />
      <Skeleton className="h-16 rounded-xl" />
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className={i % 2 === 0 ? "ml-0 h-20 w-4/5 rounded-xl" : "ml-auto h-20 w-4/5 rounded-xl"} />
        ))}
      </div>
    </div>
  );
}
