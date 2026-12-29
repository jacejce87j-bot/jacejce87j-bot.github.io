import { getApiUrl } from "@/lib/api";
import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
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
} from "lucide-react";
import { NotificationBell } from "./notification-bell";
import { useSupportUser } from "@/hooks/use-support-user";

interface LayoutProps {
  children: React.ReactNode;
}

export function AppLayout({ children }: LayoutProps) {
  const [location] = useLocation();
  const queryClient = useQueryClient();
  const { user } = useSupportUser();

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

  const supportNavGroups = [
    {
      label: "Work",
      items: [
        { href: "/", label: "Dashboard", icon: LayoutDashboard },
        { href: "/tickets", label: "Tickets", icon: Ticket },
        { href: "/service-tickets", label: "Service Tickets", icon: ClipboardList },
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
  const salesNavGroup = {
    label: "SalesDesk",
    items: [
      { href: "/sales/overview", label: "Overview", icon: LayoutDashboard },
      { href: "/sales/pipeline", label: "Pipeline", icon: TrendingUp },
      { href: "/sales/leads", label: "Leads", icon: UserPlus },
      { href: "/sales/deals", label: "Deals", icon: ClipboardList },
      { href: "/sales/stock", label: "Stock & pricing", icon: Boxes },
      { href: "/sales/activities", label: "Activities", icon: ClipboardList },
      { href: "/sales/calendar", label: "Calendar", icon: CalendarDays },
      { href: "/sales/goals", label: "Goals", icon: CalendarDays },
      { href: "/sales/insights", label: "Insights", icon: BarChart3 },
      { href: "/sales/mobile", label: "Mobile", icon: Smartphone },
      { href: "/sales/rules", label: "Rules", icon: ShieldCheck },
    ],
  };
  const isSalesAccount = user?.role === "agent" && user.isSalesperson;
  const canAccessSales = isSalesAccount || user?.role === "admin" || user?.role === "supervisor";
  const navGroups = isSalesAccount
    ? [salesNavGroup]
    : canAccessSales
      ? [...supportNavGroups, salesNavGroup]
      : supportNavGroups;

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <nav aria-label="Primary navigation" className="w-16 flex-shrink-0 flex flex-col border-r border-border bg-sidebar md:w-64">
        {/* Navigation Header */}
        <div className="flex h-14 items-center justify-center border-b border-sidebar-border px-2 md:justify-between md:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <img 
              src="/orion-logo.png" 
              alt="Orion" 
              className="h-6 w-auto object-contain flex-shrink-0" 
            />
            <span className="hidden truncate text-lg font-bold tracking-tight text-sidebar-foreground md:block">
              {isSalesAccount ? "SalesDesk" : "SupportDesk"}
            </span>
          </div>
          {!isSalesAccount && <div className="hidden md:block"><NotificationBell /></div>}
        </div>

        {/* Navigation Links */}
        <div className="flex-1 overflow-y-auto py-4">
          <div className="space-y-5 px-1 md:px-3">
            {navGroups.map((group) => (
              <section key={group.label} aria-label={group.label}>
                <h2 className="hidden px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/50 md:block">
                  {group.label}
                </h2>
                <ul className="space-y-1">
                  {group.items.map((item) => {
                    const isActive =
                      location === item.href ||
                      (item.href !== "/" && location.startsWith(item.href));
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          className={cn(
                            "flex items-center justify-center gap-3 rounded-md px-2 py-2 text-sm font-medium transition-colors md:justify-start md:px-3",
                            isActive
                              ? "bg-sidebar-accent text-sidebar-accent-foreground"
                              : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                          )}
                          aria-label={item.label}
                          title={item.label}
                        >
                          <item.icon className="h-4 w-4" />
                          <span className="hidden md:inline">{item.label}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </div>

        {/* User Footer & Logout */}
        <div className="border-t border-sidebar-border p-2 md:p-3">
          <div className="mb-2 hidden rounded-md px-3 py-2 md:block">
            <div className="truncate text-sm font-medium text-sidebar-foreground">
              {[user?.firstName, user?.lastName].filter(Boolean).join(" ") ||
                "Support user"}
            </div>
            <div className="truncate text-xs text-sidebar-foreground/60">
              {user?.email || "Signed in"}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-3 rounded-md px-2 py-2 text-sm font-medium text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent/50 hover:text-sidebar-foreground md:justify-start md:px-3"
            aria-label="Log out"
            title="Log out"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden md:inline">Log out</span>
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