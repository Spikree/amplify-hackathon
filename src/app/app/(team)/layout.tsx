import { Suspense } from "react";
import { AppSidebar } from "@/components/team/AppSidebar";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { requireManager } from "@/server/auth";
import { requireTeam } from "@/server/team";

export default function Layout({ children }: LayoutProps<"/app">) {
  return (
    <SidebarProvider className="dashboard text-sm">
      <Suspense fallback={<div className="hidden w-(--sidebar-width) shrink-0 border-r bg-sidebar md:block" />}>
        <TeamSidebar />
      </Suspense>
      <SidebarInset className="min-w-0 bg-muted">
        <div className="flex h-14 items-center px-3 md:hidden">
          <SidebarTrigger className="size-11" />
          <span className="pl-1 font-display text-lg">Covered</span>
        </div>
        <div className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-8 sm:py-8">
          <Suspense fallback={<Loading />}>{children}</Suspense>
        </div>
      </SidebarInset>
      <Toaster position="bottom-right" />
    </SidebarProvider>
  );
}

/** Pages check the login themselves. A layout isn't run again on every visit, so it can't. */
async function TeamSidebar() {
  const [manager, team] = await Promise.all([requireManager(), requireTeam()]);
  const counts = { "/app/staff": team.staff.length, "/app/skills": team.skills.length };
  return <AppSidebar team={team.name} manager={manager} counts={counts} />;
}

const Loading = () => (
  <div role="status" aria-label="Loading">
    <Skeleton className="h-8 w-40" />
    <Skeleton className="mt-3 h-5 w-72 max-w-full" />
    <Skeleton className="mt-8 h-64 w-full" />
  </div>
);
