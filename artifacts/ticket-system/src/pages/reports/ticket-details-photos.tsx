import { getApiUrl } from "@/lib/api";
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { ArrowLeft, Download, RefreshCw } from "lucide-react";
import { AppLayout } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  exportTicketDetailsPhotoPdf,
  type TicketDetailPhotoRow,
} from "@/lib/ticket-details-photo-pdf";
import { useSupportUser } from "@/hooks/use-support-user";

type Organization = { id: number; name: string };
type TicketDetailsResponse = {
  total: number;
  truncated: boolean;
  rows: TicketDetailPhotoRow[];
};

const columns: Array<{ key: keyof TicketDetailPhotoRow; label: string }> = [
  { key: "ticketId", label: "Ticket ID" },
  { key: "createdAt", label: "Created at" },
  { key: "organizationName", label: "Organisation Name" },
  { key: "client", label: "Client" },
  { key: "fleetNum", label: "Fleet Num" },
  { key: "reg", label: "Registration" },
  { key: "vin", label: "VIN" },
  { key: "engine", label: "Engine" },
  { key: "make", label: "Make" },
  { key: "model", label: "Model" },
  { key: "colour", label: "Colour" },
  { key: "odo", label: "Odometer" },
  { key: "vesaNum", label: "VESA Number" },
  { key: "hours", label: "Hours" },
  { key: "trackingType", label: "Tracking Device Type" },
  { key: "trackingImei", label: "Tracking IMEI" },
  { key: "trackingCellNum", label: "Tracking Cell Number" },
  { key: "cameraType", label: "Camera Device Type" },
  { key: "deviceId", label: "Camera Device ID" },
  { key: "deviceCellNo", label: "Camera Device Cell Number" },
  { key: "channel", label: "Channel" },
  { key: "subject", label: "Ticket subject" },
];

const pad = (value: number) => String(value).padStart(2, "0");
function toLocalDateTimeInput(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function getAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem("userToken") || localStorage.getItem("auth_token") || localStorage.getItem("token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export default function TicketDetailsPhotosReport() {
  const { user } = useSupportUser();
  const role = String(user?.role ?? "").toLowerCase();
  const canView = role === "admin" || role === "supervisor";
  const now = new Date();
  const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const [from, setFrom] = useState(toLocalDateTimeInput(monthAgo));
  const [to, setTo] = useState(toLocalDateTimeInput(now));
  const [organizationId, setOrganizationId] = useState("all");
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [rows, setRows] = useState<TicketDetailPhotoRow[]>([]);
  const [total, setTotal] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [loadingOrganizations, setLoadingOrganizations] = useState(true);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadOrganizations() {
      if (!canView) {
        setLoadingOrganizations(false);
        return;
      }
      setLoadingOrganizations(true);
      try {
        const response = await fetch(getApiUrl("/api/organizations?limit=500&sortBy=name"), {
          credentials: "include",
          headers: getAuthHeaders(),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? `Unable to load organisations (${response.status})`);
        if (!cancelled) setOrganizations(Array.isArray(body.data) ? body.data : []);
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Unable to load organisations");
      } finally {
        if (!cancelled) setLoadingOrganizations(false);
      }
    }
    void loadOrganizations();
    return () => { cancelled = true; };
  }, []);

  async function loadReport() {
    if (!canView) {
      setError("Admin or supervisor access is required to view ticket-detail reports.");
      return;
    }
    if (!from || !to || new Date(from) > new Date(to)) {
      setError("Choose a valid date and time range.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const rangeStart = new Date(from);
      const rangeEnd = new Date(to);
      rangeEnd.setSeconds(59, 999);
      const params = new URLSearchParams({
        from: rangeStart.toISOString(),
        to: rangeEnd.toISOString(),
        organizationId,
        includePhotos: "true",
      });
      const response = await fetch(getApiUrl(`/api/reports/ticket-details?${params.toString()}`), {
        credentials: "include",
        headers: getAuthHeaders(),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? `Unable to load ticket-detail report (${response.status})`);
      const report = body as TicketDetailsResponse;
      setRows(report.rows ?? []);
      setTotal(Number(report.total ?? 0));
      setTruncated(Boolean(report.truncated));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load ticket-detail report");
      setRows([]);
      setTotal(0);
      setTruncated(false);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (canView) void loadReport();
  }, [canView]);

  async function exportPdf() {
    setExporting(true);
    setError(null);
    try {
      await exportTicketDetailsPhotoPdf(rows);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : "Unable to export PDF report");
    } finally {
      setExporting(false);
    }
  }

  function displayValue(row: TicketDetailPhotoRow, key: keyof TicketDetailPhotoRow) {
    if (key === "ticketId") return `#${row.ticketId}`;
    if (key === "createdAt") return new Date(row.createdAt).toLocaleString();
    if (key === "organizationName") return row.organizationName || "Unassigned";
    if (key === "photos") return `${row.photos.length} photo${row.photos.length === 1 ? "" : "s"}`;
    const value = row[key];
    return typeof value === "string" && value ? value : "—";
  }

  return (
    <AppLayout>
      <main className="flex-1 space-y-5 overflow-auto p-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link href="/reports">
              <Button variant="ghost" size="icon" aria-label="Back to reports"><ArrowLeft className="h-4 w-4" /></Button>
            </Link>
            <div>
              <h1 className="text-2xl font-bold">Ticket Details with Photos</h1>
              <p className="text-sm text-muted-foreground">Portrait PDF with all ticket columns and ticket/public-reply photos.</p>
            </div>
          </div>
          <Button variant="outline" onClick={() => void exportPdf()} disabled={loading || exporting || rows.length === 0}>
            <Download className="mr-2 h-4 w-4" />{exporting ? "Creating PDF…" : "Export portrait PDF"}
          </Button>
        </header>

        {!canView && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">Admin or supervisor access is required to view ticket-detail reports.</p>}
        {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}

        <Card>
          <CardHeader><CardTitle>Report Filters</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-xs text-muted-foreground">Created from
              <Input type="datetime-local" value={from} onChange={(event) => setFrom(event.target.value)} />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">Created to
              <Input type="datetime-local" value={to} onChange={(event) => setTo(event.target.value)} />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">Organisation
              <select
                className="h-9 min-w-56 rounded-md border border-input bg-background px-3 text-sm text-foreground"
                value={organizationId}
                onChange={(event) => setOrganizationId(event.target.value)}
                disabled={loadingOrganizations}
              >
                <option value="all">All Organisations</option>
                {organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
              </select>
            </label>
            <Button onClick={() => void loadReport()} disabled={!canView || loading || loadingOrganizations}>
              <RefreshCw className="mr-2 h-4 w-4" />{loading ? "Loading…" : "Run report"}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Ticket Records · {total.toLocaleString()}</CardTitle></CardHeader>
          <CardContent>
            {loading ? <p className="text-sm text-muted-foreground">Loading ticket details…</p> : rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">No tickets found for the selected organisation and date/time range.</p>
            ) : (
              <div className="overflow-auto">
                <table className="w-full min-w-[1800px] border-collapse text-sm">
                  <thead><tr className="border-b bg-muted/50 text-left">
                    {columns.map((column) => <th key={column.key} className="whitespace-nowrap p-3">{column.label}</th>)}
                    <th className="whitespace-nowrap p-3">Photos</th>
                  </tr></thead>
                  <tbody>{rows.map((row) => (
                    <tr key={row.ticketId} className="border-b align-top">
                      {columns.map((column) => (
                        <td key={`${row.ticketId}-${column.key}`} className="whitespace-nowrap p-3">
                          {displayValue(row, column.key)}
                        </td>
                      ))}
                      <td className="whitespace-nowrap p-3">{displayValue(row, "photos")}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
        {truncated && <p role="status" className="text-sm text-amber-700">Showing the first 10,000 of {total.toLocaleString()} tickets. Narrow the date/time range to export the complete result set.</p>}
      </main>
    </AppLayout>
  );
}
