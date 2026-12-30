import { getApiUrl, getAuthHeaders } from "@/lib/api";
import { useQuery } from "@tanstack/react-query";
import {
  useGetDashboardStats,
  useGetDashboardActivity,
  useGetTicketVolume,
  useGetAgentWorkload,
  useGetSlaHealth,
} from "@workspace/api-client-react";
import { AppLayout } from "@/components/layout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { formatRelativeTime, getInitials } from "@/lib/utils";
import {
  BarChart as RechartsBarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  Legend,
} from "recharts";
import {
  Ticket,
  CheckCircle2,
  Clock,
  AlertTriangle,
  ArrowUpRight,
  Settings2,
} from "lucide-react";
import { Link } from "wouter";
import { useSupportUser } from "@/hooks/use-support-user";

type QueueItem = {
  id: string;
  href: string;
  name: string;
  organisation: string | null;
  createdAt: string;
  status: string;
  owner: string | null;
};

type TicketQueueResponse = {
  data: Array<{
    id: number;
    subject: string;
    status: string;
    createdAt: string;
    organization: { name: string } | null;
    requester: { name: string } | null;
    assignee: { name: string } | null;
  }>;
  total: number;
};

type ServiceQueueResponse =
  | {
      mode: "manager";
      data: Array<{
        ticketId: number;
        subject: string;
        organizationName: string | null;
        stage: string;
        createdAt: string;
        lastJobCard: {
          cardNumber: number;
          status: string;
          fieldAgentName: string | null;
        } | null;
      }>;
    }
  | { mode: "technician"; data: unknown[] };

type LeadQueueResponse = {
  data: Array<{
    id: number;
    name: string;
    company: string;
    status: string;
    createdAt: string;
    organization: { name: string } | null;
    customerLeadCompany: { name: string } | null;
    owner: { name: string } | null;
  }>;
};

type RoutingStatus = {
  onCall: { name: string; isOnline: boolean } | null;
  backup: { name: string; isOnline: boolean } | null;
};

async function fetchDashboardData<T>(path: string): Promise<T> {
  const response = await fetch(getApiUrl(path), {
    credentials: "include",
    headers: getAuthHeaders(),
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.error ?? `Unable to load dashboard data (${response.status})`);
  }
  return body as T;
}

function statusPillClass(status: string) {
  switch (status.toLowerCase()) {
    case "open":
    case "new":
    case "assigned":
    case "in_software":
    case "triage":
    case "scheduled":
    case "software_verification":
    case "client_signoff":
    case "accounts":
      return "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200";
    case "pending":
    case "in_hardware":
    case "ready_to_close":
    case "intake":
    case "awaiting_scheduling":
    case "software_verification_pending":
      return "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200";
    case "solved":
    case "closed":
    case "completed":
    case "signed_off":
    case "hardware_complete":
    case "client_signed_off":
      return "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200";
    case "urgent":
      return "border-destructive/30 bg-destructive/10 text-destructive";
    default:
      return "border-border bg-muted text-muted-foreground";
  }
}

function QueueCard({
  title,
  href,
  rows,
  isLoading,
  emptyText,
}: {
  title: string;
  href: string;
  rows: QueueItem[];
  isLoading: boolean;
  emptyText: string;
}) {
  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
        <Link href={href} className="inline-flex items-center gap-1 text-sm text-link hover:underline">
          View All <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </CardHeader>
      <CardContent className="space-y-1">
        {isLoading ? (
          Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="flex items-center justify-between gap-3 border-b py-3 last:border-0">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-3 w-2/3 animate-pulse rounded bg-muted" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
              </div>
              <div className="h-6 w-20 animate-pulse rounded-full bg-muted" />
            </div>
          ))
        ) : rows.length ? (
          rows.slice(0, 5).map((row) => (
            <Link
              key={row.id}
              href={row.href}
              className="flex items-center justify-between gap-3 border-b py-3 last:border-0 hover:bg-muted/30"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{row.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {row.organisation || "No Organisation"} ·{" "}
                  <time dateTime={row.createdAt} title={new Date(row.createdAt).toLocaleString()}>
                    {formatRelativeTime(row.createdAt)}
                  </time>
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Badge variant="outline" className={`capitalize ${statusPillClass(row.status)}`}>
                  {row.status.replaceAll("_", " ")}
                </Badge>
                {row.owner ? (
                  <span className="flex items-center gap-1.5" title={row.owner}>
                    <Avatar className="h-7 w-7">
                      <AvatarFallback className="text-[10px]">{getInitials(row.owner)}</AvatarFallback>
                    </Avatar>
                    <span className="hidden max-w-24 truncate text-xs sm:inline">{row.owner}</span>
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">Unassigned</span>
                )}
              </div>
            </Link>
          ))
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">{emptyText}</p>
        )}
      </CardContent>
    </Card>
  );
}

export default function Dashboard() {
  const { user } = useSupportUser();
  const isSalesAccount = user?.role === "agent" && user.isSalesperson;
  const canAccessSales = isSalesAccount || user?.role === "admin" || user?.role === "supervisor";
  const { data: stats } = useGetDashboardStats();
  const { data: activity } = useGetDashboardActivity({ limit: 10 });
  const {
    data: volume,
    isLoading: isVolumeLoading,
    isError: isVolumeError,
  } = useGetTicketVolume();
  const { data: workload } = useGetAgentWorkload();
  const { data: sla } = useGetSlaHealth();

  const routingQuery = useQuery<RoutingStatus>({
    queryKey: ["/api/dashboard/routing-status"],
    queryFn: () => fetchDashboardData("/api/dashboard/routing-status"),
    staleTime: 30_000,
  });
  const unassignedTicketsQuery = useQuery<TicketQueueResponse>({
    queryKey: ["/api/tickets", "dashboard-unassigned", user?.id],
    queryFn: () => fetchDashboardData("/api/tickets?status=open&assigneeId=unassigned&limit=5&sortBy=createdAt&sortDir=asc"),
    enabled: Boolean(user && !isSalesAccount),
    staleTime: 30_000,
  });
  const oldestTicketsQuery = useQuery<TicketQueueResponse>({
    queryKey: ["/api/tickets", "dashboard-oldest-open", user?.id],
    queryFn: () => fetchDashboardData("/api/tickets?status=open&limit=5&sortBy=createdAt&sortDir=asc"),
    enabled: Boolean(user && !isSalesAccount),
    staleTime: 30_000,
  });
  const serviceQueueQuery = useQuery<ServiceQueueResponse>({
    queryKey: ["/api/service-workflow", "dashboard-queue", user?.id],
    queryFn: () => fetchDashboardData("/api/service-workflow?excludeClosed=true&sortBy=createdAt&sortDir=asc&limit=5"),
    enabled: Boolean(user && !isSalesAccount),
    staleTime: 30_000,
  });
  const newLeadsQuery = useQuery<LeadQueueResponse>({
    queryKey: ["/api/sales/leads", "dashboard-new", user?.id],
    queryFn: () => fetchDashboardData("/api/sales/leads?status=new&sortBy=createdAt&sortDir=asc&limit=5"),
    enabled: Boolean(user && canAccessSales && !isSalesAccount),
    staleTime: 30_000,
  });

  const slaData = sla ? [
    { name: "On Track", value: sla.onTrack, color: "hsl(var(--chart-2))" },
    { name: "At Risk", value: sla.atRisk, color: "hsl(var(--chart-3))" },
    { name: "Breached", value: sla.breached, color: "hsl(var(--chart-4))" },
  ] : [];

  const toTicketQueueItem = (ticket: TicketQueueResponse["data"][number]): QueueItem => ({
    id: String(ticket.id),
    href: `/tickets/${ticket.id}`,
    name: ticket.subject || `Ticket #${ticket.id}`,
    organisation: ticket.organization?.name ?? null,
    createdAt: ticket.createdAt,
    status: ticket.status,
    owner: ticket.assignee?.name ?? null,
  });
  const serviceQueueRows = serviceQueueQuery.data?.mode === "manager"
    ? [...serviceQueueQuery.data.data]
      .filter((row) => row.stage !== "closed")
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
      .slice(0, 5)
      .map((row): QueueItem => ({
        id: String(row.ticketId),
        href: `/service-tickets?ticketId=${row.ticketId}`,
        name: row.subject || `Ticket #${row.ticketId}`,
        organisation: row.organizationName,
        createdAt: row.createdAt,
        status: row.stage,
        owner: row.lastJobCard?.fieldAgentName ?? null,
      }))
    : [];
  const newLeadRows = (newLeadsQuery.data?.data ?? [])
    .slice()
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .slice(0, 5)
    .map((lead): QueueItem => ({
      id: String(lead.id),
      href: "/sales/leads?status=new",
      name: lead.name || lead.company,
      organisation: lead.organization?.name ?? lead.customerLeadCompany?.name ?? lead.company,
      createdAt: lead.createdAt,
      status: lead.status,
      owner: lead.owner?.name ?? null,
    }));

  const hasVolume = Boolean(volume?.some((day) => day.created > 0 || day.solved > 0));

  return (
    <AppLayout>
      <div className="flex-1 space-y-6 p-6 pt-6 md:p-8">
        <div className="flex items-center justify-between">
          <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Link href="/tickets?status=open" className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Card className="h-full transition-colors hover:border-primary/50 hover:bg-muted/20">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Open Tickets</CardTitle>
                <Ticket className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{stats ? stats.openTickets.toLocaleString() : "—"}</div>
                {stats && <p className="text-xs text-muted-foreground">{stats.unassigned.toLocaleString()} active tickets are unassigned</p>}
              </CardContent>
            </Card>
          </Link>
          <Link href="/tickets?status=pending" className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Card className="h-full transition-colors hover:border-primary/50 hover:bg-muted/20">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Pending</CardTitle>
                <Clock className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{stats ? stats.pendingTickets.toLocaleString() : "—"}</div>
              </CardContent>
            </Card>
          </Link>
          <Link href="/tickets?resolvedToday=true" className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Card className="h-full transition-colors hover:border-primary/50 hover:bg-muted/20">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Solved Today</CardTitle>
                <CheckCircle2 className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{stats ? stats.solvedToday.toLocaleString() : "—"}</div>
              </CardContent>
            </Card>
          </Link>
          <Link href="/tickets?status=open&priority=urgent" className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Card className="h-full transition-colors hover:border-primary/50 hover:bg-muted/20">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium text-destructive">Urgent</CardTitle>
                <AlertTriangle className="h-4 w-4 text-destructive" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-destructive">{stats ? stats.urgentTickets.toLocaleString() : "—"}</div>
              </CardContent>
            </Card>
          </Link>
        </div>

        {routingQuery.isLoading ? (
          <div className="h-12 animate-pulse rounded-md bg-muted" aria-label="Loading routing status" />
        ) : routingQuery.isError ? (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
            <span>Routing status is unavailable.</span>
            <Link href="/settings"><Button variant="outline" size="sm"><Settings2 className="mr-2 h-4 w-4" />Configure</Button></Link>
          </div>
        ) : routingQuery.data && !routingQuery.data.onCall && !routingQuery.data.backup ? (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
            <span className="font-medium">Ticket routing is not configured.</span>
            <Link href="/settings"><Button variant="outline" size="sm"><Settings2 className="mr-2 h-4 w-4" />Configure</Button></Link>
          </div>
        ) : routingQuery.data ? (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <div><CardTitle>Routing Status</CardTitle><CardDescription>Current primary and backup availability</CardDescription></div>
              <Link href="/settings" className="text-sm text-link hover:underline">Manage</Link>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              {[
                ["On-Call", routingQuery.data.onCall],
                ["Backup", routingQuery.data.backup],
              ].map(([label, agent]) => {
                const routingAgent = agent as RoutingStatus["onCall"];
                return (
                  <div key={label as string} className="flex items-center justify-between rounded-md border p-3">
                    <div>
                      <p className="text-xs text-muted-foreground">{label as string}</p>
                      <p className="font-medium">{routingAgent?.name ?? "Not Configured"}</p>
                    </div>
                    <Badge variant={routingAgent?.isOnline ? "default" : "secondary"}>
                      {routingAgent?.isOnline ? "Online" : "Offline"}
                    </Badge>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        ) : null}

        <section aria-label="Action queues" className="grid gap-4 xl:grid-cols-2">
          {!isSalesAccount && user && (
            <>
              <QueueCard
                title="Unassigned Tickets"
                href="/tickets?status=open&assigneeId=unassigned"
                rows={(unassignedTicketsQuery.data?.data ?? []).map(toTicketQueueItem)}
                isLoading={unassignedTicketsQuery.isLoading}
                emptyText="No unassigned open Tickets."
              />
              <QueueCard
                title="Oldest Open Tickets"
                href="/tickets?status=open&sortBy=createdAt&sortDir=asc"
                rows={(oldestTicketsQuery.data?.data ?? []).map(toTicketQueueItem)}
                isLoading={oldestTicketsQuery.isLoading}
                emptyText="No open Tickets."
              />
              {serviceQueueQuery.isLoading && (
                <QueueCard title="Service Tickets by Stage" href="/service-tickets" rows={[]} isLoading emptyText="" />
              )}
              {serviceQueueQuery.isSuccess && serviceQueueQuery.data.mode === "manager" && (
                <QueueCard
                  title="Service Tickets by Stage"
                  href="/service-tickets"
                  rows={serviceQueueRows}
                  isLoading={false}
                  emptyText="No open Service Tickets."
                />
              )}
            </>
          )}
          {canAccessSales && !isSalesAccount && user && newLeadsQuery.isLoading && (
            <QueueCard title="New Leads Awaiting Contact" href="/sales/leads" rows={[]} isLoading emptyText="" />
          )}
          {canAccessSales && !isSalesAccount && user && newLeadsQuery.isSuccess && (
            <QueueCard
              title="New Leads Awaiting Contact"
              href="/sales/leads"
              rows={newLeadRows}
              isLoading={false}
              emptyText="No new Leads awaiting contact."
            />
          )}
        </section>

        <div className="grid gap-4 lg:grid-cols-7">
          <Card className="min-w-0 lg:col-span-4">
            <CardHeader>
              <CardTitle>Ticket Volume</CardTitle>
              <CardDescription>Created vs Solved over the last 14 days</CardDescription>
            </CardHeader>
            <CardContent className="pl-2">
              {isVolumeLoading ? (
                <div className="h-[300px] animate-pulse rounded-md bg-muted" aria-label="Loading ticket volume" />
              ) : isVolumeError ? (
                <div role="alert" className="flex h-[300px] items-center justify-center text-sm text-destructive">
                  Unable to load Ticket Volume.
                </div>
              ) : !hasVolume ? (
                <div className="flex h-[300px] items-center justify-center text-sm text-muted-foreground">
                  No ticket volume recorded in the last 14 days.
                </div>
              ) : (
                <div className="h-[320px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={volume} margin={{ top: 8, right: 16, bottom: 18, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis
                        dataKey="date"
                        interval={0}
                        angle={-25}
                        textAnchor="end"
                        height={48}
                        tickFormatter={(value) => new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                        stroke="hsl(var(--muted-foreground))"
                        fontSize={11}
                      />
                      <YAxis allowDecimals={false} stroke="hsl(var(--muted-foreground))" fontSize={12} />
                      <Tooltip
                        contentStyle={{ backgroundColor: "hsl(var(--popover))", borderColor: "hsl(var(--border))" }}
                        labelFormatter={(value) => new Date(value).toLocaleDateString()}
                        formatter={(value, name) => [Number(value).toLocaleString(), name]}
                      />
                      <Legend />
                      <Line type="monotone" dataKey="created" stroke="hsl(var(--chart-1))" strokeWidth={2} dot={false} name="Created" />
                      <Line type="monotone" dataKey="solved" stroke="hsl(var(--chart-2))" strokeWidth={2} dot={false} name="Solved" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0 lg:col-span-3">
            <CardHeader><CardTitle>Recent Activity</CardTitle></CardHeader>
            <CardContent>
              {activity?.length ? (
                <div className="divide-y">
                  {activity.map((event) => {
                    const actor = event.agentName || "System";
                    return (
                      <Link key={event.id} href={`/tickets/${event.ticketId}`} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0 hover:bg-muted/20">
                        <Avatar className="h-8 w-8 shrink-0">
                          <AvatarFallback className="text-[10px]">{getInitials(actor)}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-sm font-medium">
                            {actor} {event.description}
                          </p>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <time dateTime={event.createdAt} title={new Date(event.createdAt).toLocaleString()}>
                              {formatRelativeTime(event.createdAt)}
                            </time>
                            <span>·</span>
                            <span className="truncate">{event.ticketSubject || `Ticket #${event.ticketId}`}</span>
                          </div>
                        </div>
                        <ArrowUpRight className="mt-1 h-3.5 w-3.5 shrink-0 text-link" />
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <p className="py-8 text-center text-sm text-muted-foreground">No Recent Activity.</p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-7">
          <Card className="min-w-0 lg:col-span-4">
            <CardHeader>
              <CardTitle>Agent Workload</CardTitle>
              <CardDescription>Open tickets by assignee</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                  <RechartsBarChart data={workload} layout="vertical" margin={{ left: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal vertical={false} stroke="hsl(var(--border))" />
                    <XAxis type="number" allowDecimals={false} stroke="hsl(var(--muted-foreground))" fontSize={12} />
                    <YAxis dataKey="agentName" type="category" stroke="hsl(var(--muted-foreground))" fontSize={12} width={80} />
                    <Tooltip contentStyle={{ backgroundColor: "hsl(var(--popover))", borderColor: "hsl(var(--border))" }} />
                    <Bar dataKey="openCount" stackId="a" fill="hsl(var(--chart-1))" name="Open" radius={[0, 4, 4, 0]} />
                    <Bar dataKey="urgentCount" stackId="a" fill="hsl(var(--chart-4))" name="Urgent" radius={[0, 4, 4, 0]} />
                  </RechartsBarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
          <Card className="min-w-0 lg:col-span-3">
            <CardHeader><CardTitle>SLA Health</CardTitle></CardHeader>
            <CardContent className="flex items-center justify-center">
              <div className="h-[250px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={slaData} cx="50%" cy="50%" innerRadius={60} outerRadius={80} paddingAngle={5} dataKey="value">
                      {slaData.map((entry, index) => <Cell key={`cell-${index}`} fill={entry.color} />)}
                    </Pie>
                    <Tooltip contentStyle={{ backgroundColor: "hsl(var(--popover))", borderColor: "hsl(var(--border))" }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppLayout>
  );
}
