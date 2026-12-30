import { getApiUrl } from "@/lib/api";
import { Link, useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard,
  Ticket,
  Users,
  Building2,
  Settings,
  Headset,
  FolderCog,
  BarChart3,
  Gauge,
  Activity,
  BookOpen,
  Boxes,
  LogOut,
  TrendingUp,
  UserPlus,
  CalendarDays,
  ClipboardList,
  Smartphone,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronDown,
  type LucideIcon,
} from "lucide-react";
import { NotificationBell } from "./notification-bell";
import { useSupportUser } from "@/hooks/use-support-user";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface LayoutProps {
  children: React.ReactNode;
}

type NavigationBadgeKey = "tickets" | "serviceTickets" | "leads";
type NavigationItem = { href: string; label: string; icon: LucideIcon; badgeKey?: NavigationBadgeKey };
type NavigationGroup = { label: string; items: NavigationItem[] };
type NavigationCountState = { data: number | undefined; isLoading: boolean; isError: boolean };

const supportNavGroups: NavigationGroup[] = [
  {
    label: "Work",
    items: [
      { href: "/", label: "Dashboard", icon: LayoutDashboard },
      { href: "/tickets", label: "Tickets", icon: Ticket, badgeKey: "tickets" },
      { href: "/service-tickets", label: "Service Tickets", icon: ClipboardList, badgeKey: "serviceTickets" },
    ],
  },
  {
    label: "People & Accounts",
    items: [
      { href: "/contacts", label: "Contacts", icon: Users },
      { href: "/organizations", label: "Organisations", icon: Building2 },
      { href: "/users", label: "Users", icon: Users },
      { href: "/agents", label: "Agents", icon: Headset },
    ],
  },
  {
    label: "Fleet / Operations",
    items: [
      { href: "/devicetypes", label: "Device Types", icon: FolderCog },
      { href: "/reports/health", label: "Vehicle Health", icon: Activity },
      { href: "/stock", label: "Stock", icon: Boxes },
    ],
  },
  {
    label: "Analytics",
    items: [
      { href: "/reports", label: "Reports", icon: BarChart3 },
      { href: "/reports/builder", label: "Report Builder", icon: BarChart3 },
      { href: "/reports/agent-kpis", label: "Agent KPIs", icon: Gauge },
    ],
  },
  {
    label: "Knowledge / Administration",
    items: [
      { href: "/knowledge-base", label: "Knowledge Base", icon: BookOpen },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

const salesNavGroup: NavigationGroup = {
  label: "SalesDesk",
  items: [
    { href: "/sales/overview", label: "Overview", icon: LayoutDashboard },
    { href: "/sales/pipeline", label: "Pipeline", icon: TrendingUp },
    { href: "/sales/leads", label: "Leads", icon: UserPlus, badgeKey: "leads" },
    { href: "/sales/deals", label: "Deals", icon: ClipboardList },
    { href: "/sales/stock", label: "Stock & Pricing", icon: Boxes },
    { href: "/sales/activities", label: "Activities", icon: ClipboardList },
    { href: "/sales/calendar", label: "Calendar", icon: CalendarDays },
    { href: "/sales/goals", label: "Goals", icon: CalendarDays },
    { href: "/sales/insights", label: "Insights", icon: BarChart3 },
    { href: "/sales/mobile", label: "Mobile", icon: Smartphone },
    { href: "/sales/rules", label: "Rules", icon: ShieldCheck },
  ],
};

function readCollapsedGroups(userId: string | undefined): Record<string, boolean> {
  if (!userId) return {};
  try {
    const saved = localStorage.getItem(`supportdesk_sidebar_groups:${userId}`);
    const parsed: unknown = saved ? JSON.parse(saved) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const groups: Record<string, boolean> = {};
    for (const [label, value] of Object.entries(parsed)) {
      if (typeof value === "boolean") groups[label] = value;
    }
    return groups;
  } catch {
    return {};
  }
}

async function fetchNavigationCount(path: string, countKey: "total" | "count") {
  const token = localStorage.getItem("userToken") || localStorage.getItem("auth_token") || localStorage.getItem("token");
  const response = await fetch(getApiUrl(path), {
    credentials: "include",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? `Unable to load navigation count (${response.status})`);
  const value = Number(body[countKey]);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error("Navigation count returned an invalid value.");
  }
  return value;
}

export function AppLayout({ children }: LayoutProps) {
  const [location] = useLocation();
  const queryClient = useQueryClient();
  const { user } = useSupportUser();
  const isSalesAccount = user?.role === "agent" && user.isSalesperson;
  const canAccessSales = isSalesAccount || user?.role === "admin" || user?.role === "supervisor";
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches,
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () =>
      typeof window !== "undefined"
        && window.matchMedia("(max-width: 767px)").matches
        ? true
        : localStorage.getItem("supportdesk_sidebar_collapsed") === "true",
  );
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(
    () => readCollapsedGroups(user?.id),
  );
  const [groupPreferencesUserId, setGroupPreferencesUserId] = useState(user?.id);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const syncViewport = (event: MediaQueryList | MediaQueryListEvent) => {
      setIsMobile(event.matches);
      if (event.matches) {
        setSidebarCollapsed(true);
      } else {
        setSidebarCollapsed(localStorage.getItem("supportdesk_sidebar_collapsed") === "true");
      }
    };
    syncViewport(media);
    media.addEventListener("change", syncViewport);
    return () => media.removeEventListener("change", syncViewport);
  }, []);

  useEffect(() => {
    if (!isMobile) {
      localStorage.setItem("supportdesk_sidebar_collapsed", String(sidebarCollapsed));
    }
  }, [isMobile, sidebarCollapsed]);

  useEffect(() => {
    setCollapsedGroups(readCollapsedGroups(user?.id));
    setGroupPreferencesUserId(user?.id);
  }, [user?.id]);

  const ticketsCountQuery = useQuery({
    queryKey: ["/api/tickets", "navigation-count", user?.id],
    queryFn: () => fetchNavigationCount("/api/tickets?status=open&limit=1", "total"),
    enabled: Boolean(user && !isSalesAccount),
    staleTime: 30_000,
    retry: 1,
  });
  const serviceTicketsCountQuery = useQuery({
    queryKey: ["/api/service-workflow", "navigation-count", user?.id],
    queryFn: () => fetchNavigationCount("/api/service-workflow?summary=true", "count"),
    enabled: Boolean(user && !isSalesAccount),
    staleTime: 30_000,
    retry: 1,
  });
  const leadsCountQuery = useQuery({
    queryKey: ["/api/sales/leads", "navigation-count", user?.id],
    queryFn: () => fetchNavigationCount("/api/sales/leads?summary=true", "count"),
    enabled: Boolean(user && canAccessSales),
    staleTime: 30_000,
    retry: 1,
  });

  const navigationCounts: Partial<Record<NavigationBadgeKey, NavigationCountState>> = {
    tickets: ticketsCountQuery,
    serviceTickets: serviceTicketsCountQuery,
    leads: leadsCountQuery,
  };
  const countDescriptions: Record<NavigationBadgeKey, string> = {
    tickets: "open",
    serviceTickets: "active",
    leads: "active",
  };

  const isActiveRoute = (href: string) => location === href || (href !== "/" && location.startsWith(href));

  const handleLogout = () => {
    // 1. Get token before clearing storage
    const token = localStorage.getItem("userToken") || localStorage.getItem("auth_token") || localStorage.getItem("token");

    // 2. Synchronously wipe ALL local and session storage FIRST
    localStorage.removeItem("userToken");
    localStorage.removeItem("auth_token");
    localStorage.removeItem("token");
    // also remove legacy keys
    localStorage.removeItem("user_token");
    sessionStorage.clear();

    // 3. Clear TanStack Query memory cache entirely
    queryClient.removeQueries({ queryKey: ["/api/auth/user"] });
    queryClient.clear();

    // 4. Non-blocking fire-and-forget backend notification
    if (token) {
      fetch(getApiUrl("/api/auth/logout"), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      }).catch(() => {}); // Intentionally non-blocking
    }

    // 4b. Clear any global/native token copies used by mobile/native transport
    try {
      if ((globalThis as any).__AUTH_TOKEN__) delete (globalThis as any).__AUTH_TOKEN__;
      if ((globalThis as any).__API_BASE_URL__) delete (globalThis as any).__API_BASE_URL__;
    } catch (e) {
      // ignore
    }

    // 5. Calculate correct login path respecting Vite BASE_URL
    const baseUrl = import.meta.env.BASE_URL || "/";
    const loginPath = baseUrl.endsWith("/") ? `${baseUrl}login` : `${baseUrl}/login`;

    // 6. Hard redirect to login screen
    window.location.href = loginPath;
  };

  const navGroups = isSalesAccount
    ? [salesNavGroup]
    : canAccessSales
      ? [...supportNavGroups, salesNavGroup]
      : supportNavGroups;
  const activeGroupLabel = navGroups.find((group) =>
    group.items.some((item) => isActiveRoute(item.href)),
  )?.label;

  useEffect(() => {
    if (!user?.id || groupPreferencesUserId !== user.id) return;
    const storedState = { ...collapsedGroups };
    if (activeGroupLabel) storedState[activeGroupLabel] = false;
    localStorage.setItem(`supportdesk_sidebar_groups:${user.id}`, JSON.stringify(storedState));
  }, [activeGroupLabel, collapsedGroups, groupPreferencesUserId, user?.id]);

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {isMobile && !sidebarCollapsed ? (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setSidebarCollapsed(true)}
          className="fixed inset-0 z-40 bg-black/40"
        />
      ) : null}
      <nav
        className={cn(
          "border-r border-border bg-sidebar flex-shrink-0 flex flex-col",
          isMobile ? "fixed inset-y-0 left-0 z-50" : "relative",
          sidebarCollapsed ? "w-16" : "w-64",
        )}
      >
        {/* Navigation Header */}
        <div className={cn("h-14 flex items-center border-b border-sidebar-border", sidebarCollapsed ? "justify-center px-2" : "justify-between px-4")}>
          {!sidebarCollapsed ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/orion-logo.png"
                alt="Orion"
                className="h-6 w-auto object-contain flex-shrink-0"
              />
              <span className="font-bold text-lg text-sidebar-foreground tracking-tight truncate">
                {isSalesAccount ? "SalesDesk" : "SupportDesk"}
              </span>
            </div>
          ) : (
            <img src="/orion-logo.png" alt={isSalesAccount ? "SalesDesk" : "SupportDesk"} className="h-6 w-auto object-contain" />
          )}
          <div className="flex items-center gap-1">
            {!isSalesAccount && !sidebarCollapsed && <NotificationBell />}
            <button
              type="button"
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
              className="rounded p-1.5 text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground"
            >
              {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Navigation Links */}
        <div className="flex-1 overflow-y-auto py-4">
          <div className={cn("space-y-4", sidebarCollapsed ? "px-2" : "px-3")}>
            {navGroups.map((group, groupIndex) => {
              const isActiveGroup = group.label === activeGroupLabel;
              const isGroupCollapsed = !isActiveGroup && Boolean(collapsedGroups[group.label]);
              return (
              <section
                key={group.label}
                aria-label={group.label}
                className={cn(
                  "relative",
                  sidebarCollapsed && groupIndex > 0 && "border-t border-sidebar-border/70 pt-2",
                )}
              >
                <button
                  type="button"
                  aria-expanded={!isGroupCollapsed}
                  aria-label={`${isGroupCollapsed ? "Expand" : "Collapse"} ${group.label} navigation${isActiveGroup ? ", active page group" : ""}`}
                  title={`${group.label}${isActiveGroup ? " - Active Page" : ""}`}
                  disabled={isActiveGroup}
                  onClick={() => setCollapsedGroups((current) => ({
                    ...current,
                    [group.label]: !current[group.label],
                  }))}
                  className={cn(
                    "relative flex h-7 w-full items-center text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/50 hover:text-sidebar-foreground disabled:cursor-default",
                    sidebarCollapsed ? "justify-center px-1" : "justify-between px-3",
                  )}
                >
                  {sidebarCollapsed && isActiveGroup && (
                    <span aria-hidden="true" className="absolute -left-2 h-5 w-1 rounded-r bg-sidebar-primary" />
                  )}
                  <span className={sidebarCollapsed ? "sr-only" : ""}>{group.label}</span>
                  <ChevronDown className={cn("h-3 w-3 transition-transform duration-150", isGroupCollapsed && "-rotate-90")} />
                </button>
                <div
                  aria-hidden={isGroupCollapsed}
                  inert={isGroupCollapsed}
                  className={cn(
                    "grid transition-[grid-template-rows] duration-150 ease-out",
                    isGroupCollapsed ? "grid-rows-[0fr]" : "grid-rows-[1fr]",
                  )}
                >
                  <div className="min-h-0 overflow-hidden">
                    <ul className="space-y-1">
                    {group.items.map((item) => {
                      const isActive = isActiveRoute(item.href);
                      const countQuery = item.badgeKey ? navigationCounts[item.badgeKey] : undefined;
                      const countDescription = !countQuery
                        ? undefined
                        : countQuery.isLoading
                          ? "count loading"
                          : countQuery.isError
                            ? "count unavailable"
                            : countQuery.data !== undefined
                              ? `${countQuery.data.toLocaleString()} ${item.badgeKey ? countDescriptions[item.badgeKey] : "items"}`
                              : undefined;
                      const badgeText = countQuery?.isLoading
                        ? "..."
                        : countQuery?.isError
                          ? "!"
                          : countQuery?.data?.toLocaleString();
                      const link = (
                        <Link
                          href={item.href}
                          aria-label={countDescription ? `${item.label}, ${countDescription}` : item.label}
                          className={cn(
                            "relative flex items-center rounded-md py-2 text-sm font-medium transition-colors",
                            sidebarCollapsed ? "justify-center px-2" : "gap-3 px-3",
                            isActive
                              ? "bg-sidebar-primary text-sidebar-primary-foreground"
                              : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground",
                          )}
                        >
                          <item.icon className="h-4 w-4 flex-shrink-0" />
                          {!sidebarCollapsed ? <span className="min-w-0 flex-1 truncate">{item.label}</span> : null}
                          {badgeText !== undefined && (
                            <span
                              aria-hidden="true"
                              className={cn(
                                "rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums",
                                countQuery?.isError
                                  ? "bg-destructive text-destructive-foreground"
                                  : isActive
                                    ? "bg-sidebar-primary-foreground/20 text-current"
                                    : "bg-sidebar-accent text-sidebar-foreground",
                                sidebarCollapsed && "absolute right-1 top-1 min-w-4 max-w-8 truncate px-1 text-center",
                              )}
                            >
                              {badgeText}
                            </span>
                          )}
                        </Link>
                      );
                      return (
                        <li key={item.href}>
                          {sidebarCollapsed ? (
                            <Tooltip>
                              <TooltipTrigger asChild>{link}</TooltipTrigger>
                              <TooltipContent side="right">
                                {item.label}{countDescription ? ` · ${countDescription}` : ""}
                              </TooltipContent>
                            </Tooltip>
                          ) : link}
                        </li>
                      );
                    })}
                    </ul>
                  </div>
                </div>
              </section>
              );
            })}
          </div>
        </div>

        {/* User Footer & Logout */}
        <div className={cn("border-t border-sidebar-border", sidebarCollapsed ? "p-2" : "p-3")}>
          {!sidebarCollapsed ? (
            <div className="mb-2 rounded-md px-3 py-2">
              <div className="truncate text-sm font-medium text-sidebar-foreground">
                {[user?.firstName, user?.lastName].filter(Boolean).join(" ") ||
                  "Support user"}
              </div>
              <div className="truncate text-xs text-sidebar-foreground/60">
                {user?.email || "Signed in"}
              </div>
            </div>
          ) : null}
          <button
            type="button"
            onClick={handleLogout}
            title={sidebarCollapsed ? "Log out" : undefined}
            aria-label={sidebarCollapsed ? "Log out" : undefined}
            className={cn(
              "flex w-full items-center rounded-md py-2 text-sm font-medium text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent/50 hover:text-sidebar-foreground",
              sidebarCollapsed ? "justify-center px-2" : "gap-3 px-3",
            )}
          >
            <LogOut className="h-4 w-4" />
            {!sidebarCollapsed ? "Log out" : null}
          </button>
        </div>
      </nav>

      {/* Main Content Viewport */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <div className="flex-1 overflow-y-auto">{children}</div>
      </main>
    </div>
  );
}