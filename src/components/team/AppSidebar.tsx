"use client";

import {
  ChevronsUpDown,
  LayoutDashboard,
  LogOut,
  Settings,
  Tags,
  UserCog,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { startTransition } from "react";
import { Mark } from "@/components/Mark";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { logOut } from "@/lib/auth";
import type { Manager } from "@/server/auth";
import { Face } from "./Face";

const groups = [
  { name: "", pages: [{ href: "/app", name: "Overview", icon: LayoutDashboard }] },
  {
    name: "Team",
    pages: [
      { href: "/app/staff", name: "Staff", icon: Users },
      { href: "/app/skills", name: "Skills", icon: Tags },
      { href: "/app/managers", name: "Managers", icon: UserCog },
    ],
  },
  { name: "Setup", pages: [{ href: "/app/settings", name: "Settings", icon: Settings }] },
];

export function AppSidebar({
  team,
  manager,
  counts,
}: {
  team: string;
  manager: Manager;
  counts: Record<string, number>;
}) {
  const path = usePathname();
  const { setOpenMobile } = useSidebar();
  return (
    <Sidebar>
      <SidebarHeader className="px-3 pt-4">
        <Link
          href="/app"
          className="flex items-center gap-3 rounded-lg p-1.5"
          onClick={() => setOpenMobile(false)}
        >
          <Mark className="size-9 shrink-0" />
          <span className="grid min-w-0 leading-tight">
            <span className="truncate font-semibold text-foreground">{team}</span>
            <span className="text-xs text-muted-foreground">Covered</span>
          </span>
        </Link>
      </SidebarHeader>
      <SidebarContent className="pt-2">
        <nav aria-label="Main">
          {groups.map((group) => (
            <SidebarGroup key={group.name} className="px-3 py-1.5">
              {group.name && <SidebarGroupLabel>{group.name}</SidebarGroupLabel>}
              <SidebarGroupContent>
                <SidebarMenu>
                  {group.pages.map(({ href, name, icon: Icon }) => (
                    <SidebarMenuItem key={href}>
                      <SidebarMenuButton asChild isActive={path === href} className="h-9">
                        <Link
                          href={href}
                          aria-current={path === href ? "page" : undefined}
                          onClick={() => setOpenMobile(false)}
                        >
                          <Icon />
                          {name}
                          {counts[href] > 0 && (
                            <span
                              aria-hidden
                              className="ml-auto text-xs text-muted-foreground tabular-nums"
                            >
                              {counts[href]}
                            </span>
                          )}
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </nav>
      </SidebarContent>
      <SidebarFooter className="px-3 pb-4">
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg" aria-label="Your account">
                  <Face name={manager.name} />
                  <span className="grid min-w-0 flex-1 leading-tight">
                    <span className="truncate font-medium text-foreground">{manager.name}</span>
                    <span className="truncate text-xs text-muted-foreground">{manager.email}</span>
                  </span>
                  <ChevronsUpDown className="ml-auto" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" className="w-(--radix-dropdown-menu-trigger-width)">
                <DropdownMenuItem onSelect={() => startTransition(() => logOut())}>
                  <LogOut />
                  Log out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
