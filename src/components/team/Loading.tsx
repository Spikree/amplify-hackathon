import { Skeleton } from "@/components/ui/skeleton";

/** Shows as soon as a page is chosen, while its details are on the way. */
export const Loading = ({ title }: { title: string }) => (
  <>
    <h1 className="text-title">{title}</h1>
    <div role="status" aria-label="Loading">
      <Skeleton className="mt-3 h-6 w-80 max-w-full" />
      <Skeleton className="mt-9 h-96 rounded-3xl" />
    </div>
  </>
);
