import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";

/** What's around each page: the top bar, and messages in the corner. */
export const Shell = ({ header, children }: { header: ReactNode; children: ReactNode }) => (
  <div className="[--wrap:100rem]">
    {header}
    <main className="wrap pt-8 pb-20 sm:pt-14">{children}</main>
    <Toaster position="bottom-right" />
  </div>
);

/** Keeps the top bar's place until it's ready. */
export const NoHeader = () => <div className="h-27 border-b md:h-17" />;
