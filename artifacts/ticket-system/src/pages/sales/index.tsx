import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppLayout } from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getApiUrl, getAuthHeaders } from "@/lib/api";
import { useSupportUser } from "@/hooks/use-support-user";
import { useToast } from "@/hooks/use-toast";
import { Download, Plus, RefreshCw, Search, Upload } from "lucide-react";
import * as XLSX from "xlsx";

type MailMessage = {
  id: number;
  folder: "inbox" | "sent" | "draft";
  direction: "inbound" | "outbound";
  fromAddress: string;
  toAddresses: string[];
  ccAddresses: string[];
  subject: string;
  textBody: string;
  htmlBody: string | null;
  isRead: boolean;
  dealId: number | null;
  leadId: number | null;
  organizationId: number | null;
  sentAt: string | null;
  receivedAt: string | null;
};
type MailTemplate = { id: number; name: string; subject: string; bodyText: string };
type MailAccountStatus = {
  hasSalespersonProfile: boolean;
  mailboxConfigured: boolean;
  emailAddress: string | null;
  smtpUsername: string | null;
  imapUsername: string | null;
  smtpConfigured: boolean;
  imapConfigured: boolean;
  smtpServerConfigured: boolean;
  imapServerConfigured: boolean;
  encryptionConfigured: boolean;
  imapMailbox: string | null;
};

type Stage = string;
type StageKind = "active" | "won" | "lost";
type GoalPeriod = "weekly" | "monthly" | "quarterly";
type Organization = { id: number; name: string; isArchived?: boolean };
type SalesAgent = { id: number; name: string; email: string };
type CrmStockItem = {
  id: number;
  sku?: string | null;
  code: string;
  name: string;
  category: string;
  itemType: "physical" | "service" | "recurring" | "data";
  unit: string;
  quantityOnHand: number;
  unitPriceExclVat: number | null;
  priceStatus: "fixed" | "on_request" | "not_listed";
  currency: string;
  isDiscontinued: boolean;
};
type CrmPriceStatus = CrmStockItem["priceStatus"];
type StockAllocationDraft = { stockItemId: string; quantity: string };
type PipelineStage = {
  id: number;
  pipelineId: number;
  name: string;
  stageKey: string;
  stageKind: StageKind;
  position: number;
  probability: number;
  rottingDays: number | null;
  isArchived: boolean;
};
type Pipeline = { id: number; name: string; isDefault: boolean; isArchived: boolean; stages: PipelineStage[] };
type Deal = {
  id: number;
  title: string;
  value: number;
  currency: string;
  stage: Stage;
  stageName: string;
  stageKind: StageKind;
  stagePosition: number;
  stageProbability: number;
  label: string;
  pipelineId: number;
  pipelineStageId: number;
  vehicleCount: number;
  stockAllocations: { stockItemId: number; quantity: number; name: string; sku: string | null; unit: string; stockSource?: "legacy" | "crm" }[];
  stageRottingDays: number | null;
  stageEnteredAt: string;
  pipeline: { id: number; name: string; isArchived: boolean } | null;
  organizationId: number | null;
  organization: Organization | null;
  customerLeadCompanyId: number | null;
  customerLeadCompany: { id: number; name: string } | null;
  ownerAgentId: number;
  owner: { id: number; name: string; isArchived: boolean } | null;
  ownerArchived: boolean;
  createdBy: { name: string } | null;
  isArchived: boolean;
  expectedCloseDate: string | null;
  lastActivityAt: string | null;
  nextStepDueAt: string | null;
};
type Activity = {
  id: number;
  dealId: number | null;
  organizationId: number | null;
  activityType: string;
  subject: string | null;
  notes: string | null;
  nextStep: string | null;
  nextStepDueAt: string | null;
  occurredAt: string;
  organization: Organization | null;
  salesperson: { name: string } | null;
};
type Goal = {
  id: number;
  agentId: number;
  period: GoalPeriod;
  periodStart: string;
  periodEnd: string;
  targetActivities: number;
  targetDealsCreated: number;
  targetDealsWon: number;
  targetValue: number;
  agent: { name: string; isArchived: boolean } | null;
  progress: { activities: number; dealsCreated: number; dealsWon: number; valueWon: number };
};
type Options = {
  organizations: Organization[];
  customerLeadCompanies: { id: number; name: string }[];
  contacts: { id: number; name: string; organizationId: number }[];
  agents: SalesAgent[];
  stockItems: CrmStockItem[];
};
type Overview = {
  period: GoalPeriod;
  periodStart: string;
  periodEnd: string;
  activeDeals: number;
  pipelineValue: number;
  activities: number;
  overdueFollowUps: number;
  openPipelineValue: number;
  wonDeals: number;
};
type CalendarActivity = Activity & { deal: { id: number; title: string } | null };
type SalesReport = {
  period: GoalPeriod;
  periodStart: string;
  periodEnd: string;
  summary: {
    dealsCreated: number;
    dealsWon: number;
    wonValue: number;
    wonTransitions: number;
    lostTransitions: number;
    winRate: number | null;
    activities: number;
    activePipelineValue: number;
    weightedPipelineValue: number;
  };
  stageBreakdown: {
    pipelineId: number;
    pipelineName: string;
    stageId: number;
    stageName: string;
    stageKind: StageKind;
    position: number;
    probability: number;
    dealCount: number;
    value: number;
    weightedValue: number;
  }[];
  activityBreakdown: { activityType: string; total: number }[];
  agentPerformance: {
    agentId: number;
    name: string;
    isArchived: boolean;
    activities: number;
    dealsCreated: number;
    dealsWon: number;
    wonValue: number;
    activePipelineValue: number;
  }[];
};
type DealHistory = {
  stageHistory: { id: number; fromStage: Stage | null; toStage: Stage; fromStageName?: string | null; toStageName?: string; changedByUserId: string | null; note: string | null; changedAt: string }[];
  assignmentHistory: { id: number; fromAgentId: number | null; toAgentId: number; changedByUserId: string | null; reason: string | null; changedAt: string }[];
};
type Lead = {
  id: number;
  name: string;
  email: string | null;
  cellphone: string | null;
  landline: string | null;
  phone: string | null;
  company: string | null;
  source: string | null;
  vehicleCountEstimate: number | null;
  notes: string | null;
  status: "new" | "contacted" | "qualified" | "disqualified" | "converted";
  ownerAgentId: number;
  owner: { id: number; name: string; isArchived: boolean } | null;
  organization: Organization | null;
  organizationId: number | null;
  customerLeadCompanyId: number | null;
  customerLeadCompany: { id: number; name: string } | null;
  contact: { id: number; name: string } | null;
  convertedDealId: number | null;
  activityCount: number;
  lastActivityAt: string | null;
};
const leadStatuses = ["new", "contacted", "qualified", "disqualified", "converted"] as const;
type LeadActivity = {
  id: number;
  activityType: string;
  subject: string | null;
  notes: string | null;
  occurredAt: string;
};
type LeadCaptureForm = {
  name: string;
  company: string;
  email: string;
  cellphone: string;
  landline: string;
  source: string;
  vehicleCountEstimate: string;
  notes: string;
};
type DetailField = {
  id: number;
  name: string;
  fieldKey: string;
  fieldType: "text" | "number" | "date" | "single_select" | "multi_select";
  options: string[];
  isRequired: boolean;
  value: string | number | string[] | null;
};
type DealDetail = Deal & {
  fields: DetailField[];
  timeline: { id: string; type: "activity" | "stage" | "assignment"; occurredAt: string; subject: string | null; activityType?: string; notes: string | null }[];
};
type ImportDealRow = {
  title: string;
  organization: string;
  label: string;
  value: number;
  vehicleCount: number;
  stockAllocations: { stockItemId: number; quantity: number }[];
  expectedCloseDate?: string;
  ownerAgentId?: number;
};
type ImportValidation = { valid: boolean; rowsChecked: number; errors: Array<{ row: number; errors: string[] }> };

const stageLabels: Record<Stage, string> = {
  qualified: "Qualified",
  "demo-scheduled": "Demo Scheduled",
  "proposal-made": "Proposal Made",
  invoice: "Invoice",
  new: "New",
  contacted: "Contacted",
  quoted: "Quoted",
  negotiation: "Negotiation",
  won: "Won",
  lost: "Lost",
};
const stageLabel = (stage: string) => stageLabels[stage] ?? stage;
const periodLabels: Record<GoalPeriod, string> = { weekly: "Weekly", monthly: "Monthly", quarterly: "Quarterly" };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(getApiUrl(path), {
    ...init,
    headers: { ...getAuthHeaders(), ...(init?.headers ?? {}), ...(init?.body ? { "Content-Type": "application/json" } : {}) },
  });
  const responseText = response.status === 204 ? "" : await response.text();
  let body: unknown = null;
  if (responseText) {
    try {
      body = JSON.parse(responseText);
    } catch {
      const contentType = response.headers.get("content-type") ?? "unknown content type";
      throw new Error(`SalesDesk API returned a non-JSON response (HTTP ${response.status}, ${contentType}).`);
    }
  }
  if (!response.ok) {
    const message = body && typeof body === "object" && "error" in body && typeof body.error === "string"
      ? body.error
      : `SalesDesk request failed (HTTP ${response.status}).`;
    throw new Error(message);
  }
  return body as T;
}

function money(value: number) {
  return new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR", maximumFractionDigits: 0 }).format(value);
}

function priceExclVat(item: Pick<CrmStockItem, "unitPriceExclVat" | "priceStatus">) {
  if (item.priceStatus === "on_request") return "Price on request";
  if (item.priceStatus === "not_listed" || item.unitPriceExclVat === null) return "Not listed";
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(item.unitPriceExclVat);
}

function calculatePricedStockTotal(rows: StockAllocationDraft[], items: CrmStockItem[]) {
  if (!rows.length) return null;
  let totalCents = 0;
  for (const row of rows) {
    const item = items.find((candidate) => String(candidate.id) === row.stockItemId);
    const quantity = Number(row.quantity);
    if (!item || item.priceStatus !== "fixed" || item.unitPriceExclVat === null
      || !Number.isSafeInteger(quantity) || quantity < 1) return null;
    totalCents += Math.round(item.unitPriceExclVat * 100) * quantity;
  }
  const total = totalCents / 100;
  return Number.isFinite(total) ? total : null;
}

function dateLabel(value: string | null | undefined) {
  if (!value) return "Not set";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });
}

function getSastDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: "year" | "month" | "day") => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function getSastMonthKey(date = new Date()) {
  return getSastDateKey(date).slice(0, 7);
}

function shiftMonth(monthKey: string, offset: number) {
  const [year, month] = monthKey.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1 + offset, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}`;
}

function getCalendarDateKeys(monthKey: string) {
  const [year, month] = monthKey.split("-").map(Number);
  const firstDayOffset = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cellCount = Math.ceil((firstDayOffset + daysInMonth) / 7) * 7;
  return Array.from({ length: cellCount }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1, index - firstDayOffset + 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
  });
}

function dateTimeLabelSast(value: string) {
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone: "Africa/Johannesburg",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function dateTimeLocalToSastIso(value: string) {
  const date = new Date(`${value}:00+02:00`);
  if (Number.isNaN(date.getTime())) throw new Error("Enter a valid follow-up date and time.");
  return date.toISOString();
}

function isValidCount(value: string) {
  const count = Number(value);
  return value.trim() !== "" && Number.isSafeInteger(count) && count >= 0;
}

function areStockRowsValid(rows: StockAllocationDraft[]) {
  const selectedIds = rows.map((row) => row.stockItemId);
  return rows.every((row) =>
    row.stockItemId !== ""
    && Number.isSafeInteger(Number(row.quantity))
    && Number(row.quantity) > 0,
  ) && new Set(selectedIds).size === selectedIds.length;
}

export default function SalesDesk() {
  const [location, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { user } = useSupportUser();
  const { toast } = useToast();
  const leadership = user?.role === "admin" || user?.role === "supervisor";
  const salesperson = user?.role === "agent" && user.isSalesperson === true;
  const section = location.split("/")[2] || "overview";
  const [period, setPeriod] = useState<GoalPeriod>("monthly");
  const [calendarMonth, setCalendarMonth] = useState(getSastMonthKey);
  const [selectedCalendarDay, setSelectedCalendarDay] = useState(getSastDateKey);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [selectedStage, setSelectedStage] = useState("all");
  const [selectedPipelineId, setSelectedPipelineId] = useState("");
  const [showClosedDeals, setShowClosedDeals] = useState(false);
  const [leadFormOpen, setLeadFormOpen] = useState(false);
  const [draggingDealId, setDraggingDealId] = useState<number | null>(null);
  const [moveDealId, setMoveDealId] = useState<number | null>(null);
  const [dealSearch, setDealSearch] = useState("");
  const [selectedDealIds, setSelectedDealIds] = useState<number[]>([]);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkEditForm, setBulkEditForm] = useState({ ownerAgentId: "", stageId: "", value: "", reason: "" });
  const [importOpen, setImportOpen] = useState(false);
  const [importRows, setImportRows] = useState<ImportDealRow[]>([]);
  const [importValidation, setImportValidation] = useState<ImportValidation | null>(null);
  const [detailsDeal, setDetailsDeal] = useState<Deal | null>(null);
  const [detailValues, setDetailValues] = useState<Record<string, string | number | string[] | null>>({});
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [leadEditMode, setLeadEditMode] = useState(false);
  const [leadEditForm, setLeadEditForm] = useState<LeadCaptureForm>({
    name: "",
    company: "",
    email: "",
    cellphone: "",
    landline: "",
    source: "",
    vehicleCountEstimate: "",
    notes: "",
  });
  const [leadSearch, setLeadSearch] = useState("");
  const [leadStatusFilter, setLeadStatusFilter] = useState(() => {
    const status = new URLSearchParams(window.location.search).get("status");
    return leadStatuses.find((candidate) => candidate === status) ?? "all";
  });
  const [dealForm, setDealForm] = useState({ organizationId: "", customerLeadCompanyId: "", ownerAgentId: "", title: "", label: "New", stageId: "", vehicleCount: "", stockAllocations: [] as StockAllocationDraft[], value: "0", expectedCloseDate: "" });
  const [leadForm, setLeadForm] = useState({ name: "", email: "", cellphone: "", landline: "", company: "", source: "", vehicleCountEstimate: "", notes: "", ownerAgentId: "" });
  const [leadActivityForm, setLeadActivityForm] = useState({ activityType: "call", subject: "", notes: "" });
  const [activityForm, setActivityForm] = useState({
    organizationId: "",
    dealId: "",
    salespersonAgentId: "",
    activityType: "call",
    subject: "",
    notes: "",
    nextStep: "",
    nextStepDueAt: "",
  });
  const [goalForm, setGoalForm] = useState({
    agentId: "",
    targetActivities: "0",
    targetDealsCreated: "0",
    targetDealsWon: "0",
    targetValue: "0",
  });
  const [historyDeal, setHistoryDeal] = useState<Deal | null>(null);
  const [reassigningDeal, setReassigningDeal] = useState<Deal | null>(null);
  const [reassignForm, setReassignForm] = useState({ ownerAgentId: "", reason: "" });
  const [mailFolder, setMailFolder] = useState<"inbox" | "sent" | "draft">("inbox");
  const [composeOpen, setComposeOpen] = useState(false);
  const [mailForm, setMailForm] = useState({ to: "", cc: "", subject: "", textBody: "", dealId: "", leadId: "", organizationId: "" });
  const [mailAccountForm, setMailAccountForm] = useState({ emailAddress: "", smtpUsername: "", smtpPassword: "", imapUsername: "", imapPassword: "" });
  const [stockAdjustItem, setStockAdjustItem] = useState<CrmStockItem | null>(null);
  const [stockAdjustForm, setStockAdjustForm] = useState({ quantityDelta: "", reason: "" });
  const [stockPriceItem, setStockPriceItem] = useState<CrmStockItem | null>(null);
  const [stockPriceForm, setStockPriceForm] = useState<{
    priceStatus: CrmPriceStatus;
    unitPriceExclVat: string;
    reason: string;
  }>({ priceStatus: "fixed", unitPriceExclVat: "", reason: "" });

  useEffect(() => {
    if (section !== "leads") return;
    const status = new URLSearchParams(window.location.search).get("status");
    setLeadStatusFilter(leadStatuses.find((candidate) => candidate === status) ?? "all");
  }, [location, section]);

  useEffect(() => {
    if (section !== "leads") return;
    const params = new URLSearchParams(window.location.search);
    params.delete("status");
    if (leadStatusFilter !== "all") params.set("status", leadStatusFilter);
    const query = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
    );
  }, [leadStatusFilter, section]);

  const optionsQuery = useQuery({
    queryKey: ["/api/sales/options"],
    queryFn: () => request<Options>("/api/sales/options"),
  });
  const pipelinesQuery = useQuery({
    queryKey: ["/api/sales/pipelines"],
    queryFn: () => request<{ data: Pipeline[] }>("/api/sales/pipelines"),
  });
  const overviewQuery = useQuery({
    queryKey: ["/api/sales/overview", period],
    queryFn: () => request<Overview>(`/api/sales/overview?period=${period}`),
  });
  const dealsQuery = useQuery({
    queryKey: ["/api/sales/deals", includeArchived],
    queryFn: () => request<{ data: Deal[] }>(`/api/sales/deals${includeArchived ? "?includeArchived=true" : ""}`),
  });
  const leadsQuery = useQuery({
    queryKey: ["/api/sales/leads", leadSearch, section === "leads" ? leadStatusFilter : "all"],
    queryFn: () => {
      const params = new URLSearchParams();
      if (leadSearch) params.set("q", leadSearch);
      if (section === "leads" && leadStatusFilter !== "all") params.set("status", leadStatusFilter);
      const query = params.toString();
      return request<{ data: Lead[] }>(`/api/sales/leads${query ? `?${query}` : ""}`);
    },
  });
  const activitiesQuery = useQuery({
    queryKey: ["/api/sales/activities"],
    queryFn: () => request<{ data: Activity[] }>("/api/sales/activities"),
  });
  const goalsQuery = useQuery({
    queryKey: ["/api/sales/goals", period],
    queryFn: () => request<{ data: Goal[] }>(`/api/sales/goals?period=${period}`),
  });
  const calendarQuery = useQuery({
    queryKey: ["/api/sales/activities/calendar", calendarMonth],
    queryFn: () => request<{
      month: string;
      periodStart: string;
      periodEnd: string;
      truncated: boolean;
      data: CalendarActivity[];
    }>(`/api/sales/activities/calendar?month=${calendarMonth}`),
    enabled: section === "calendar",
  });
  const reportsQuery = useQuery({
    queryKey: ["/api/sales/reports", period],
    queryFn: () => request<SalesReport>(`/api/sales/reports?period=${period}`),
    enabled: section === "insights",
  });
  const historyQuery = useQuery({
    queryKey: ["/api/sales/deals/history", historyDeal?.id],
    queryFn: () => request<DealHistory>(`/api/sales/deals/${historyDeal!.id}/history`),
    enabled: Boolean(historyDeal),
  });
  const leadActivitiesQuery = useQuery({
    queryKey: ["/api/sales/leads", selectedLead?.id, "activities"],
    queryFn: () => request<{ data: LeadActivity[] }>(`/api/sales/leads/${selectedLead!.id}/activities`),
    enabled: Boolean(selectedLead),
  });
  const mailStatusQuery = useQuery({
    queryKey: ["/api/sales/mail/status", user?.id],
    queryFn: () => request<{ data: MailAccountStatus }>("/api/sales/mail/status"),
  });
  const mailMessagesQuery = useQuery({
    queryKey: ["/api/sales/mail/messages", user?.id, mailFolder],
    queryFn: () => request<{ data: MailMessage[] }>(`/api/sales/mail/messages?folder=${mailFolder}`),
    enabled: section === "mail" && Boolean(mailStatusQuery.data?.data.mailboxConfigured),
  });
  const mailTemplatesQuery = useQuery({
    queryKey: ["/api/sales/mail/templates"],
    queryFn: () => request<{ data: MailTemplate[] }>("/api/sales/mail/templates"),
  });
  const crmStockQuery = useQuery({
    queryKey: ["/api/sales/crm-stock"],
    queryFn: () => request<{ data: CrmStockItem[] }>("/api/sales/crm-stock"),
    enabled: section === "stock",
  });
  useEffect(() => {
    const account = mailStatusQuery.data?.data;
    if (account) {
      setMailAccountForm((current) => ({
        ...current,
        emailAddress: account.emailAddress ?? "",
        smtpUsername: account.smtpUsername ?? "",
        imapUsername: account.imapUsername ?? "",
      }));
    }
  }, [mailStatusQuery.data]);
  const dealDetailQuery = useQuery({
    queryKey: ["/api/sales/deals", detailsDeal?.id, "detail"],
    queryFn: () => request<{ data: DealDetail }>(`/api/sales/deals/${detailsDeal!.id}/detail`),
    enabled: Boolean(detailsDeal),
  });
  useEffect(() => {
    const data = dealDetailQuery.data?.data;
    if (data) setDetailValues(Object.fromEntries(data.fields.map((field) => [field.fieldKey, field.value])));
  }, [dealDetailQuery.data]);

  const options = optionsQuery.data;
  const pipelines = pipelinesQuery.data?.data ?? [];
  const selectedPipeline = pipelines.find((pipeline) => String(pipeline.id) === selectedPipelineId)
    ?? pipelines.find((pipeline) => pipeline.isDefault)
    ?? pipelines[0];
  const pipelineStages = selectedPipeline?.stages.filter((stage) => !stage.isArchived) ?? [];
  const leads = leadsQuery.data?.data ?? [];
  const deals = dealsQuery.data?.data ?? [];
  const bulkSelectedDeals = deals.filter((deal) => selectedDealIds.includes(deal.id));
  const bulkPipelineIds = [...new Set(bulkSelectedDeals.map((deal) => deal.pipelineId))];
  const bulkStages = bulkPipelineIds.length === 1
    ? pipelines.find((pipeline) => pipeline.id === bulkPipelineIds[0])?.stages.filter((stage) => stage.stageKind === "active" && !stage.isArchived) ?? []
    : [];
  const activities = activitiesQuery.data?.data ?? [];
  const goals = goalsQuery.data?.data ?? [];
  const calendarActivities = calendarQuery.data?.data ?? [];
  const report = reportsQuery.data;
  const calendarEventsByDate = new Map<string, CalendarActivity[]>();
  for (const activity of calendarActivities) {
    if (!activity.nextStepDueAt) continue;
    const dateKey = getSastDateKey(new Date(activity.nextStepDueAt));
    calendarEventsByDate.set(dateKey, [...(calendarEventsByDate.get(dateKey) ?? []), activity]);
  }
  const calendarDates = getCalendarDateKeys(calendarMonth);
  const selectedCalendarActivities = calendarEventsByDate.get(selectedCalendarDay) ?? [];
  const dealListRows = deals.filter((deal) =>
    !dealSearch || `${deal.title} ${deal.organization?.name ?? deal.customerLeadCompany?.name ?? ""}`.toLowerCase().includes(dealSearch.toLowerCase()),
  );
  const visibleDeals = useMemo(
    () => deals.filter((deal) =>
      (!selectedPipeline || deal.pipelineId === selectedPipeline.id)
      && (selectedStage === "all" || String(deal.pipelineStageId) === selectedStage)
      && (!dealSearch || `${deal.title} ${deal.organization?.name ?? deal.customerLeadCompany?.name ?? ""}`.toLowerCase().includes(dealSearch.toLowerCase())),
    ),
    [deals, selectedPipeline, selectedStage, dealSearch],
  );
  const openDeals = deals.filter((deal) => !deal.isArchived && deal.stageKind === "active");
  const dealCompanyName = (deal: Deal | null | undefined) =>
    deal?.organization?.name ?? deal?.customerLeadCompany?.name ?? "Customer Lead";
  const activityCompanyName = (activity: Activity) =>
    activity.organization?.name ?? dealCompanyName(deals.find((deal) => deal.id === activity.dealId));
  const selectedActivityDeal = openDeals.find((deal) => deal.id === Number(activityForm.dealId));
  const activityRequiresFollowUp = Boolean(selectedActivityDeal);
  const activityFormValid = Boolean(activityForm.organizationId || selectedActivityDeal)
    && (salesperson || Boolean(activityForm.salespersonAgentId))
    && Boolean(activityForm.nextStep.trim()) === Boolean(activityForm.nextStepDueAt)
    && (!activityRequiresFollowUp || Boolean(activityForm.nextStep.trim()));
  const isBusy = [optionsQuery, pipelinesQuery, overviewQuery, dealsQuery, leadsQuery, activitiesQuery, goalsQuery, calendarQuery, reportsQuery, crmStockQuery].some((query) => query.isLoading);
  const queryError = [
    optionsQuery.error,
    pipelinesQuery.error,
    overviewQuery.error,
    dealsQuery.error,
    leadsQuery.error,
    activitiesQuery.error,
    goalsQuery.error,
    calendarQuery.error,
    reportsQuery.error,
    section === "stock" ? crmStockQuery.error : null,
  ].find((error): error is Error => error instanceof Error);

  const invalidateSales = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["/api/sales"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/sales/deals"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/sales/pipelines"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/sales/leads"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/sales/activities"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/sales/activities/calendar"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/sales/goals"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/sales/overview"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/sales/reports"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/sales/mail/status"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/sales/mail/messages"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/sales/crm-stock"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/sales/options"] }),
    ]);
  };
  const mutation = useMutation({
    mutationFn: ({ path, method, data }: { path: string; method: string; data?: unknown; successTitle?: string }) =>
      request(path, { method, ...(data === undefined ? {} : { body: JSON.stringify(data) }) }),
    onSuccess: async (_result, variables) => {
      await invalidateSales();
      toast({ title: variables.successTitle ?? "SalesDesk updated" });
    },
    onError: (error) => toast({
      title: "Could not update SalesDesk",
      description: error instanceof Error ? error.message : "Try again.",
      variant: "destructive",
    }),
  });
  const updateLeadMutation = useMutation({
    mutationFn: ({ leadId, data }: {
      leadId: number;
      data: Omit<LeadCaptureForm, "vehicleCountEstimate"> & { vehicleCountEstimate: number | null };
    }) =>
      request<{ data: Lead }>(`/api/sales/leads/${leadId}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: data.name,
          company: data.company,
          email: data.email || null,
          cellphone: data.cellphone || null,
          landline: data.landline || null,
          source: data.source || null,
          vehicleCountEstimate: data.vehicleCountEstimate,
          notes: data.notes || null,
        }),
      }),
    onSuccess: async ({ data }) => {
      await invalidateSales();
      setSelectedLead(data);
      setLeadEditMode(false);
      toast({ title: "Lead details updated" });
    },
    onError: (error) => toast({
      title: "Could not update lead details",
      description: error instanceof Error ? error.message : "Try again.",
      variant: "destructive",
    }),
  });

  const sendMail = (event: React.FormEvent) => {
    event.preventDefault();
    const to = mailForm.to.split(/[,;]/).map((entry) => entry.trim()).filter(Boolean);
    const cc = mailForm.cc.split(/[,;]/).map((entry) => entry.trim()).filter(Boolean);
    mutation.mutate({
      path: "/api/sales/mail/send",
      method: "POST",
      data: {
        to,
        cc,
        subject: mailForm.subject,
        textBody: mailForm.textBody,
        ...(mailForm.dealId ? { dealId: Number(mailForm.dealId) } : {}),
        ...(mailForm.leadId ? { leadId: Number(mailForm.leadId) } : {}),
        ...(mailForm.organizationId ? { organizationId: Number(mailForm.organizationId) } : {}),
      },
      successTitle: "Email sent",
    }, {
      onSuccess: () => {
        setComposeOpen(false);
        setMailFolder("sent");
        setMailForm({ to: "", cc: "", subject: "", textBody: "", dealId: "", leadId: "", organizationId: "" });
      },
    });
  };

  const saveDraft = () => {
    const to = mailForm.to.split(/[,;]/).map((entry) => entry.trim()).filter(Boolean);
    mutation.mutate({
      path: "/api/sales/mail/drafts",
      method: "POST",
      data: {
        to,
        cc: mailForm.cc.split(/[,;]/).map((entry) => entry.trim()).filter(Boolean),
        subject: mailForm.subject,
        textBody: mailForm.textBody,
        ...(mailForm.dealId ? { dealId: Number(mailForm.dealId) } : {}),
        ...(mailForm.leadId ? { leadId: Number(mailForm.leadId) } : {}),
        ...(mailForm.organizationId ? { organizationId: Number(mailForm.organizationId) } : {}),
      },
      successTitle: "Draft saved",
    }, {
      onSuccess: () => {
        setComposeOpen(false);
        setMailFolder("draft");
      },
    });
  };

  const syncMail = () => {
    mutation.mutate({
      path: "/api/sales/mail/sync",
      method: "POST",
      successTitle: "Mailbox synced",
    });
  };

  const saveMailAccount = (event: React.FormEvent) => {
    event.preventDefault();
    mutation.mutate({
      path: "/api/sales/mail/account",
      method: "PUT",
      data: mailAccountForm,
      successTitle: "Personal mailbox settings saved",
    }, {
      onSuccess: () => setMailAccountForm((current) => ({ ...current, smtpPassword: "", imapPassword: "" })),
    });
  };

  const disconnectMailAccount = () => {
    mutation.mutate({
      path: "/api/sales/mail/account",
      method: "DELETE",
      successTitle: "Personal mailbox disconnected",
    }, {
      onSuccess: () => setMailAccountForm({ emailAddress: "", smtpUsername: "", smtpPassword: "", imapUsername: "", imapPassword: "" }),
    });
  };

  const adjustCrmStock = (event: React.FormEvent) => {
    event.preventDefault();
    const quantityDelta = Number(stockAdjustForm.quantityDelta);
    if (!stockAdjustItem || !Number.isSafeInteger(quantityDelta) || quantityDelta === 0 || !stockAdjustForm.reason.trim()) return;
    mutation.mutate({
      path: `/api/sales/crm-stock/items/${stockAdjustItem.id}/adjust`,
      method: "POST",
      data: { quantityDelta, reason: stockAdjustForm.reason.trim() },
      successTitle: "CRM stock updated",
    }, {
      onSuccess: () => {
        setStockAdjustItem(null);
        setStockAdjustForm({ quantityDelta: "", reason: "" });
      },
    });
  };

  const updateCrmStockPrice = (event: React.FormEvent) => {
    event.preventDefault();
    if (!stockPriceItem || !stockPriceForm.reason.trim()) return;
    let unitPriceExclVat: number | null = null;
    if (stockPriceForm.priceStatus === "fixed") {
      const amount = Number(stockPriceForm.unitPriceExclVat);
      if (
        !stockPriceForm.unitPriceExclVat
        || !Number.isFinite(amount)
        || amount < 0
        || Math.abs(amount * 100 - Math.round(amount * 100)) >= 0.000001
      ) return;
      unitPriceExclVat = amount;
    }

    mutation.mutate({
      path: `/api/sales/crm-stock/items/${stockPriceItem.id}/price`,
      method: "PATCH",
      data: {
        priceStatus: stockPriceForm.priceStatus,
        unitPriceExclVat,
        reason: stockPriceForm.reason.trim(),
      },
      successTitle: "Selling price updated",
    }, {
      onSuccess: () => {
        setStockPriceItem(null);
        setStockPriceForm({ priceStatus: "fixed", unitPriceExclVat: "", reason: "" });
      },
    });
  };

  const updateDealStockAllocations = (stockAllocations: StockAllocationDraft[]) => {
    const calculatedValue = calculatePricedStockTotal(stockAllocations, options?.stockItems ?? []);
    setDealForm((current) => ({
      ...current,
      stockAllocations,
      ...(calculatedValue === null ? {} : { value: calculatedValue.toFixed(2) }),
    }));
  };

  const createDeal = (event: React.FormEvent) => {
    event.preventDefault();
    const startStage = pipelineStages.find((stage) => stage.id === Number(dealForm.stageId) && stage.stageKind === "active")
      ?? pipelineStages.find((stage) => stage.stageKind === "active");
    if (!selectedPipeline || !startStage) return;
    mutation.mutate({
      path: "/api/sales/deals",
      method: "POST",
      data: {
        ...(dealForm.organizationId ? { organizationId: Number(dealForm.organizationId) } : {}),
        ...(dealForm.customerLeadCompanyId ? { customerLeadCompanyId: Number(dealForm.customerLeadCompanyId) } : {}),
        ...(dealForm.ownerAgentId ? { ownerAgentId: Number(dealForm.ownerAgentId) } : {}),
        pipelineId: selectedPipeline.id,
        stageId: startStage.id,
        title: dealForm.title.trim(),
        label: dealForm.label,
        vehicleCount: Number(dealForm.vehicleCount),
        stockAllocations: dealForm.stockAllocations.map((allocation) => ({
          stockItemId: Number(allocation.stockItemId),
          quantity: Number(allocation.quantity),
        })),
        value: Number(dealForm.value),
        ...(dealForm.expectedCloseDate ? { expectedCloseDate: dealForm.expectedCloseDate } : {}),
      },
    }, {
      onSuccess: () => setDealForm({ organizationId: "", customerLeadCompanyId: "", ownerAgentId: "", title: "", label: "New", stageId: "", vehicleCount: "", stockAllocations: [], value: "0", expectedCloseDate: "" }),
    });
  };

  const createActivity = (event: React.FormEvent) => {
    event.preventDefault();
    mutation.mutate({
      path: "/api/sales/activities",
      method: "POST",
      data: {
        ...(activityForm.organizationId ? { organizationId: Number(activityForm.organizationId) } : {}),
        ...(activityForm.dealId ? { dealId: Number(activityForm.dealId) } : {}),
        ...(!salesperson && activityForm.salespersonAgentId ? { salespersonAgentId: Number(activityForm.salespersonAgentId) } : {}),
        activityType: activityForm.activityType,
        subject: activityForm.subject.trim() || null,
        notes: activityForm.notes.trim() || null,
        durationMinutes: 0,
        ...(activityForm.nextStep.trim() && activityForm.nextStepDueAt
          ? {
            nextStep: activityForm.nextStep.trim(),
          nextStepDueAt: dateTimeLocalToSastIso(activityForm.nextStepDueAt),
          }
          : {}),
      },
    }, {
      onSuccess: () => setActivityForm({ organizationId: "", dealId: "", salespersonAgentId: "", activityType: "call", subject: "", notes: "", nextStep: "", nextStepDueAt: "" }),
    });
  };

  const createLead = (event: React.FormEvent) => {
    event.preventDefault();
    mutation.mutate({
      path: "/api/sales/leads",
      method: "POST",
      data: {
        name: leadForm.name.trim(),
        company: leadForm.company.trim(),
        ...(leadForm.email.trim() ? { email: leadForm.email.trim() } : {}),
        ...(leadForm.cellphone.trim() ? { cellphone: leadForm.cellphone.trim() } : {}),
        ...(leadForm.landline.trim() ? { landline: leadForm.landline.trim() } : {}),
        ...(leadForm.source.trim() ? { source: leadForm.source.trim() } : {}),
        ...(leadForm.vehicleCountEstimate !== "" ? { vehicleCountEstimate: Number(leadForm.vehicleCountEstimate) } : {}),
        ...(leadForm.notes.trim() ? { notes: leadForm.notes.trim() } : {}),
        ...(!salesperson && leadForm.ownerAgentId ? { ownerAgentId: Number(leadForm.ownerAgentId) } : {}),
      },
    }, {
      onSuccess: () => {
        setLeadForm({ name: "", email: "", cellphone: "", landline: "", company: "", source: "", vehicleCountEstimate: "", notes: "", ownerAgentId: "" });
        setLeadFormOpen(false);
      },
    });
  };

  const startEditingLead = (lead: Lead) => {
    setLeadEditForm({
      name: lead.name,
      company: lead.customerLeadCompany?.name || lead.company || "",
      email: lead.email ?? "",
      cellphone: lead.cellphone || lead.phone || "",
      landline: lead.landline ?? "",
      source: lead.source ?? "",
      vehicleCountEstimate: lead.vehicleCountEstimate === null ? "" : String(lead.vehicleCountEstimate),
      notes: lead.notes ?? "",
    });
    setLeadEditMode(true);
  };

  const saveLeadDetails = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedLead) return;
    const vehicleCountEstimate = leadEditForm.vehicleCountEstimate.trim() === ""
      ? null
      : Number(leadEditForm.vehicleCountEstimate);
    if (vehicleCountEstimate !== null && (!Number.isSafeInteger(vehicleCountEstimate) || vehicleCountEstimate < 0)) return;
    updateLeadMutation.mutate({
      leadId: selectedLead.id,
      data: {
        name: leadEditForm.name.trim(),
        company: leadEditForm.company.trim(),
        email: leadEditForm.email.trim(),
        cellphone: leadEditForm.cellphone.trim(),
        landline: leadEditForm.landline.trim(),
        source: leadEditForm.source.trim(),
        vehicleCountEstimate,
        notes: leadEditForm.notes.trim(),
      },
    });
  };

  const logLeadActivity = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedLead) return;
    mutation.mutate({
      path: `/api/sales/leads/${selectedLead.id}/activities`,
      method: "POST",
      data: {
        activityType: leadActivityForm.activityType,
        subject: leadActivityForm.subject.trim() || null,
        notes: leadActivityForm.notes.trim() || null,
      },
    }, {
      onSuccess: () => setLeadActivityForm({ activityType: "call", subject: "", notes: "" }),
    });
  };

  const updateLeadStatus = (lead: Lead, status: Lead["status"]) => {
    if (status === "converted" || status === lead.status) return;
    mutation.mutate({ path: `/api/sales/leads/${lead.id}`, method: "PATCH", data: { status } });
  };

  const createDealFromLead = (lead: Lead) => {
    if (lead.status === "converted" || lead.status === "disqualified") return;
    if (!lead.customerLeadCompanyId && !lead.organizationId) {
      toast({ title: "Company link required", description: "Add a Customer Lead company before creating a deal.", variant: "destructive" });
      return;
    }
    const firstActiveStage = pipelineStages.find((stage) => stage.stageKind === "active");
    setDealForm({
      organizationId: lead.organizationId ? String(lead.organizationId) : "",
      customerLeadCompanyId: lead.customerLeadCompanyId ? String(lead.customerLeadCompanyId) : "",
      ownerAgentId: salesperson ? "" : String(lead.ownerAgentId),
      title: `${lead.name} opportunity`,
      label: "New",
      stageId: firstActiveStage ? String(firstActiveStage.id) : "",
      vehicleCount: lead.vehicleCountEstimate === null ? "" : String(lead.vehicleCountEstimate),
      stockAllocations: [],
      value: "0",
      expectedCloseDate: "",
    });
    setSelectedLead(null);
    setLocation("/sales/pipeline");
  };

  const createGoal = (event: React.FormEvent) => {
    event.preventDefault();
    const bounds = overviewQuery.data;
    if (!bounds) return;
    mutation.mutate({
      path: "/api/sales/goals",
      method: "POST",
      data: {
        ...(goalForm.agentId ? { agentId: Number(goalForm.agentId) } : {}),
        period,
        periodStart: bounds.periodStart,
        periodEnd: bounds.periodEnd,
        targetActivities: Number(goalForm.targetActivities),
        targetDealsCreated: Number(goalForm.targetDealsCreated),
        targetDealsWon: Number(goalForm.targetDealsWon),
        targetValue: Number(goalForm.targetValue),
      },
    });
  };

  const changeStage = (deal: Deal, stageId: number, successTitle?: string) => {
    const target = pipelines.find((pipeline) => pipeline.id === deal.pipelineId)?.stages.find((stage) => stage.id === stageId);
    if (!target || deal.pipelineStageId === target.id) return;
    const needsReason = deal.stageKind !== "active"
      || (target.stageKind === "active" && target.position < deal.stagePosition);
    const note = needsReason
      ? window.prompt(`Reason required for ${deal.stageName} → ${target.name}:`, "")
      : "";
    if (needsReason && !note?.trim()) return;
    mutation.mutate({
      path: `/api/sales/deals/${deal.id}`,
      method: "PATCH",
      data: { stageId, ...(note?.trim() ? { note: note.trim() } : {}) },
      successTitle,
    });
  };

  const markDealOutcome = (deal: Deal, outcome: "won" | "lost") => {
    const outcomeStage = pipelines.find((pipeline) => pipeline.id === deal.pipelineId)?.stages.find((stage) => stage.stageKind === outcome && !stage.isArchived);
    if (!outcomeStage) {
      toast({ title: "Outcome unavailable", description: `This pipeline has no ${outcome} action stage.`, variant: "destructive" });
      return;
    }
    const message = outcome === "won"
      ? deal.customerLeadCompanyId
        ? "Mark this deal Won? The Customer Lead company will be linked to an organisation and its lead history will be attached to this deal."
        : "Mark this deal Won against the existing customer organisation?"
      : "Mark this deal Lost? No customer organisation will be created.";
    if (!window.confirm(message)) return;
    const successTitle = outcome === "won"
      ? deal.customerLeadCompanyId ? "Deal Won — Customer created" : "Deal Won"
      : "Deal marked Lost";
    changeStage(deal, outcomeStage.id, successTitle);
  };

  const dropDealAction = (event: React.DragEvent, action: "delete" | "won" | "lost" | "move") => {
    event.preventDefault();
    const dealId = Number(event.dataTransfer.getData("text/plain")) || draggingDealId;
    const deal = deals.find((item) => item.id === dealId);
    if (!deal) return;
    if (action === "delete") {
      if (leadership && window.confirm(`Archive “${deal.title}”?`)) {
        mutation.mutate({ path: `/api/sales/deals/${deal.id}/archive`, method: "PATCH", data: {} });
      }
    }
    else if (action === "won" || action === "lost") markDealOutcome(deal, action);
    else setMoveDealId(deal.id);
    setDraggingDealId(null);
  };

  const createPipeline = () => {
    const name = window.prompt("Name for the new pipeline:");
    if (!name?.trim()) return;
    mutation.mutate({
      path: "/api/sales/pipelines",
      method: "POST",
      data: { name: name.trim() },
    }, {
      onSuccess: () => setSelectedStage("all"),
    });
  };

  const renamePipeline = () => {
    if (!selectedPipeline) return;
    const name = window.prompt("Pipeline name:", selectedPipeline.name);
    if (!name?.trim() || name.trim() === selectedPipeline.name) return;
    mutation.mutate({ path: `/api/sales/pipelines/${selectedPipeline.id}`, method: "PATCH", data: { name: name.trim() } });
  };

  const addPipelineStage = () => {
    if (!selectedPipeline) return;
    const name = window.prompt("Name for the new active stage:");
    if (!name?.trim()) return;
    mutation.mutate({
      path: `/api/sales/pipelines/${selectedPipeline.id}/stages`,
      method: "POST",
      data: { name: name.trim(), stageKind: "active", probability: 0 },
    });
  };

  const movePipelineStage = (stage: PipelineStage, direction: -1 | 1) => {
    if (!selectedPipeline) return;
    const activeStages = selectedPipeline.stages.filter((item) => !item.isArchived && item.stageKind === "active");
    const from = activeStages.findIndex((item) => item.id === stage.id);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= activeStages.length) return;
    [activeStages[from], activeStages[to]] = [activeStages[to], activeStages[from]];
    const ordered = [...activeStages, ...selectedPipeline.stages.filter((item) => !item.isArchived && item.stageKind !== "active")];
    mutation.mutate({
      path: `/api/sales/pipelines/${selectedPipeline.id}/stages/reorder`,
      method: "PATCH",
      data: { stageIds: ordered.map((item) => item.id) },
    });
  };

  const openDealDetails = (deal: Deal) => {
    setDetailsDeal(deal);
    setDetailValues({});
  };

  const saveDealDetails = (event: React.FormEvent) => {
    event.preventDefault();
    if (!detailsDeal) return;
    mutation.mutate({
      path: `/api/sales/deals/${detailsDeal.id}/custom-fields`,
      method: "PATCH",
      data: { values: detailValues },
    });
  };

  const addCustomField = () => {
    const name = window.prompt("Name for the new deal field:");
    if (!name?.trim()) return;
    mutation.mutate({
      path: "/api/sales/custom-fields",
      method: "POST",
      data: { name: name.trim(), fieldType: "text", options: [], isRequired: false },
    });
  };

  const reassignDeal = (deal: Deal) => {
    setReassignForm({ ownerAgentId: "", reason: "" });
    setReassigningDeal(deal);
  };

  const saveReassignment = (event: React.FormEvent) => {
    event.preventDefault();
    if (!reassigningDeal || !reassignForm.ownerAgentId || !reassignForm.reason.trim()) return;
    mutation.mutate({
      path: `/api/sales/deals/${reassigningDeal.id}/reassign`,
      method: "PATCH",
      data: { ownerAgentId: Number(reassignForm.ownerAgentId), reason: reassignForm.reason.trim() },
    }, {
      onSuccess: () => {
        setReassigningDeal(null);
        setReassignForm({ ownerAgentId: "", reason: "" });
      },
    });
  };

  const archiveDeal = (deal: Deal) => {
    if (!window.confirm(`Archive “${deal.title}”?`)) return;
    mutation.mutate({ path: `/api/sales/deals/${deal.id}/archive`, method: "PATCH", data: {} });
  };

  const exportDeals = () => {
    const rows = dealListRows.map((deal) => ({
      title: deal.title,
      organization: deal.organization?.name ?? deal.customerLeadCompany?.name ?? "",
      vehicleCount: deal.vehicleCount,
      stockRequirements: deal.stockAllocations.map((allocation) => `${allocation.name} × ${allocation.quantity}`).join(", "),
      value: deal.value,
      stage: deal.stageName,
      pipeline: deal.pipeline?.name ?? "",
      owner: deal.owner?.name ?? "",
      expectedCloseDate: deal.expectedCloseDate ?? "",
    }));
    const sheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, "Deals");
    XLSX.writeFile(workbook, "salesdesk-deals.xlsx");
  };

  const downloadImportTemplate = () => {
    const sheet = XLSX.utils.json_to_sheet([
      { title: "Example opportunity", organization: "Existing organisation name", label: "New", vehicleCount: 1, stockRequirements: "SKU-001 x 2; SKU-002 x 1", value: 1000, expectedCloseDate: "2027-01-31", ownerAgentId: "" },
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, "Deals");
    XLSX.writeFile(workbook, "salesdesk-deal-import-template.xlsx");
  };

  const readImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { cellDates: true });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) throw new Error("The selected workbook has no sheets.");
      const sourceRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[firstSheetName], { defval: "" });
      const normalizedRows = sourceRows.map((source, rowIndex) => {
        const values = Object.fromEntries(Object.entries(source).map(([key, value]) => [key.trim().toLowerCase(), value]));
        const title = String(values.title ?? "").trim();
        const organization = String(values.organization ?? values.company ?? "").trim();
        const label = String(values.label ?? "New").trim() || "New";
        const rawValue = values.value === "" ? 0 : Number(values.value);
        const vehicleCount = values.vehiclecount === "" ? Number.NaN : Number(values.vehiclecount);
        const requirementParts = String(values.stockrequirements ?? "").split(";").map((part) => part.trim()).filter(Boolean);
        if (!requirementParts.length) throw new Error(`Row ${rowIndex + 2} must include at least one stock requirement.`);
        const stockAllocations = requirementParts.map((part) => {
          const match = part.match(/^(.+?)\s*(?:x|×|:)\s*(\d+)$/i);
          if (!match) throw new Error(`Row ${rowIndex + 2} has an invalid stock requirement “${part}”. Use SKU x quantity.`);
          const identifier = match[1].trim().toLocaleLowerCase();
          const item = options?.stockItems.find((stockItem) =>
            stockItem.sku?.trim().toLocaleLowerCase() === identifier
            || stockItem.name.trim().toLocaleLowerCase() === identifier,
          );
          const quantity = Number(match[2]);
          if (!item || !Number.isSafeInteger(quantity) || quantity < 1) {
            throw new Error(`Row ${rowIndex + 2} has an unknown stock item or invalid quantity in “${part}”.`);
          }
          return { stockItemId: item.id, quantity };
        });
        const rawDate = values.expectedclosedate;
        const expectedCloseDate = rawDate instanceof Date
          ? rawDate.toISOString().slice(0, 10)
          : rawDate
            ? String(rawDate).trim()
            : undefined;
        const rawOwner = values.owneragentid;
        const ownerAgentId = rawOwner === "" || rawOwner === undefined ? undefined : Number(rawOwner);
        return {
          title,
          organization,
          label,
          value: rawValue,
          vehicleCount,
          stockAllocations,
          ...(expectedCloseDate ? { expectedCloseDate } : {}),
          ...(ownerAgentId === undefined ? {} : { ownerAgentId }),
        };
      });
      if (!normalizedRows.length) throw new Error("The selected workbook contains no deal rows.");
      setImportRows(normalizedRows);
      setImportValidation(null);
    } catch (error) {
      toast({
        title: "Could not read the import file",
        description: error instanceof Error ? error.message : "Choose a valid Excel or CSV file.",
        variant: "destructive",
      });
    }
  };

  const validateImport = async () => {
    if (!selectedPipeline || !pipelineStages.find((stage) => stage.stageKind === "active")) return;
    try {
      const result = await request<ImportValidation>("/api/sales/deals/import", {
        method: "POST",
        body: JSON.stringify({
          dryRun: true,
          pipelineId: selectedPipeline.id,
          stageId: pipelineStages.find((stage) => stage.stageKind === "active")?.id,
          rows: importRows,
        }),
      });
      setImportValidation(result);
    } catch (error) {
      toast({ title: "Import validation failed", description: error instanceof Error ? error.message : "Try again.", variant: "destructive" });
    }
  };

  const runImport = async () => {
    if (!selectedPipeline || !importValidation?.valid) return;
    try {
      const result = await request<{ imported: number }>("/api/sales/deals/import", {
        method: "POST",
        body: JSON.stringify({
          dryRun: false,
          pipelineId: selectedPipeline.id,
          stageId: pipelineStages.find((stage) => stage.stageKind === "active")?.id,
          rows: importRows,
        }),
      });
      await invalidateSales();
      toast({ title: `${result.imported} deals imported` });
      setImportOpen(false);
      setImportRows([]);
      setImportValidation(null);
    } catch (error) {
      toast({ title: "Could not import deals", description: error instanceof Error ? error.message : "Try again.", variant: "destructive" });
    }
  };

  const bulkArchiveDeals = () => {
    if (!selectedDealIds.length || !window.confirm(`Archive ${selectedDealIds.length} selected deal(s)?`)) return;
    mutation.mutate({
      path: "/api/sales/deals/bulk/archive",
      method: "POST",
      data: { ids: selectedDealIds },
    }, {
      onSuccess: () => setSelectedDealIds([]),
    });
  };

  const bulkUpdateDeals = (event: React.FormEvent) => {
    event.preventDefault();
    const data: {
      ids: number[];
      ownerAgentId?: number;
      stageId?: number;
      value?: number;
      reason?: string;
      note?: string;
    } = { ids: selectedDealIds };
    if (bulkEditForm.ownerAgentId) data.ownerAgentId = Number(bulkEditForm.ownerAgentId);
    if (bulkEditForm.stageId) data.stageId = Number(bulkEditForm.stageId);
    if (bulkEditForm.value.trim()) data.value = Number(bulkEditForm.value);
    if (bulkEditForm.reason.trim()) {
      data.reason = bulkEditForm.reason.trim();
      data.note = bulkEditForm.reason.trim();
    }
    if (data.value !== undefined && (!Number.isFinite(data.value) || data.value < 0)) {
      toast({ title: "Invalid deal value", description: "Enter a non-negative value.", variant: "destructive" });
      return;
    }
    if (data.ownerAgentId !== undefined && !data.reason) {
      toast({ title: "Reason required", description: "Enter a reason for changing deal owners.", variant: "destructive" });
      return;
    }
    if (data.stageId !== undefined && bulkPipelineIds.length !== 1) {
      toast({ title: "Choose deals from one pipeline", description: "Bulk stage changes only work when all selected deals belong to the same pipeline.", variant: "destructive" });
      return;
    }
    if (data.stageId === undefined && data.ownerAgentId === undefined && data.value === undefined) {
      toast({ title: "Choose a change", description: "Select an owner, stage, or value to update.", variant: "destructive" });
      return;
    }
    mutation.mutate({
      path: "/api/sales/deals/bulk/update",
      method: "POST",
      data,
    }, {
      onSuccess: () => {
        setSelectedDealIds([]);
        setBulkEditOpen(false);
        setBulkEditForm({ ownerAgentId: "", stageId: "", value: "", reason: "" });
      },
    });
  };

  const refresh = () => void invalidateSales();
  const pageTitles: Record<string, string> = {
    overview: "Sales overview",
    pipeline: "Deal pipeline",
    leads: "Leads inbox",
    deals: "Deals list",
    stock: "CRM stock and pricing",
    activities: "Sales activities",
    calendar: "Follow-up calendar",
    mail: "CRM mail",
    goals: "Sales goals",
    insights: "Sales insights",
    mobile: "Mobile SalesDesk",
    rules: "SalesDesk rules",
  };
  const title = pageTitles[section] ?? pageTitles.overview;
  const activeReportStages = report?.stageBreakdown.filter((stage) => stage.stageKind === "active") ?? [];
  const maxReportStageDeals = Math.max(1, ...activeReportStages.map((stage) => stage.dealCount));
  const maxActivityCount = Math.max(1, ...(report?.activityBreakdown.map((activity) => activity.total) ?? []));
  const calendarMonthLabel = new Intl.DateTimeFormat("en-ZA", {
    month: "long",
    year: "numeric",
    timeZone: "Africa/Johannesburg",
  }).format(new Date(`${calendarMonth}-01T12:00:00+02:00`));
  const selectedCalendarDayLabel = new Intl.DateTimeFormat("en-ZA", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Johannesburg",
  }).format(new Date(`${selectedCalendarDay}T12:00:00+02:00`));

  return (
    <AppLayout>
      <div className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
              SalesDesk CRM
            </div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {overviewQuery.data
                ? `${periodLabels[period]} · ${dateLabel(overviewQuery.data.periodStart)} – ${dateLabel(overviewQuery.data.periodEnd)} · SAST`
                : "Sales activity, deals and targets"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Select value={period} onValueChange={(value) => setPeriod(value as GoalPeriod)}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(periodLabels).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button type="button" variant="outline" size="icon" onClick={refresh} aria-label="Refresh SalesDesk">
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <nav className="flex gap-2 overflow-x-auto border-b pb-3" aria-label="SalesDesk pages">
          {Object.entries(pageTitles).map(([key, label]) => (
            <Link
              key={key}
              href={`/sales/${key}`}
              className={`shrink-0 rounded-md px-3 py-2 text-sm font-medium ${section === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
            >
              {label.replace("Sales ", "")}
            </Link>
          ))}
        </nav>

        {isBusy ? <p className="py-12 text-center text-sm text-muted-foreground">Loading SalesDesk…</p> : null}
        {queryError && (
          <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
            {queryError.message}
          </div>
        )}

        {section === "overview" && overviewQuery.data && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <Metric title="Open leads" value={leads.filter((lead) => lead.status !== "converted" && lead.status !== "disqualified").length} />
              <Metric title="Active deals" value={overviewQuery.data.activeDeals} />
              <Metric title="Pipeline value" value={money(overviewQuery.data.pipelineValue)} />
              <Metric title="Activities this period" value={overviewQuery.data.activities} />
              <Metric title="Overdue follow-ups" value={overviewQuery.data.overdueFollowUps} danger={overviewQuery.data.overdueFollowUps > 0} />
            </div>
            <div className="grid gap-6 xl:grid-cols-3">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-3">
                  <CardTitle>Recent Leads</CardTitle>
                  <Link href="/sales/leads" className="text-sm font-medium text-link hover:underline">View All</Link>
                </CardHeader>
                <CardContent className="space-y-3">
                  {leads.slice(0, 5).map((lead) => (
                    <div key={lead.id} className="flex items-start justify-between gap-3 border-b pb-3 last:border-0 last:pb-0">
                      <div className="min-w-0">
                        <button type="button" className="truncate text-left font-medium hover:underline" onClick={() => setSelectedLead(lead)}>
                          {lead.customerLeadCompany?.name || lead.company || "No company"}
                        </button>
                        <p className="truncate text-sm text-muted-foreground">{lead.name}{lead.email ? ` · ${lead.email}` : ""}</p>
                      </div>
                      <Badge variant={lead.status === "disqualified" ? "destructive" : lead.status === "converted" ? "default" : "secondary"}>
                        {lead.status}
                      </Badge>
                    </div>
                  ))}
                  {!leads.length && <Empty>No leads yet. Add one from the Leads inbox.</Empty>}
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle>Recent Deals</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  {deals.slice(0, 5).map((deal) => <DealSummary key={deal.id} deal={deal} />)}
                  {!deals.length && <Empty>No deals yet. Create one from the pipeline.</Empty>}
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle>Upcoming Follow-Ups</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  {activities.filter((activity) => activity.nextStepDueAt).slice(0, 6).map((activity) => (
                    <div className="flex items-start justify-between gap-3 border-b pb-3 last:border-0" key={activity.id}>
                      <div><p className="font-medium">{activity.nextStep}</p><p className="text-sm text-muted-foreground">{activityCompanyName(activity)}</p></div>
                      <Badge variant={new Date(activity.nextStepDueAt!).getTime() < Date.now() ? "destructive" : "secondary"}>{dateLabel(activity.nextStepDueAt)}</Badge>
                    </div>
                  ))}
                  {!activities.some((activity) => activity.nextStepDueAt) && <Empty>No follow-ups recorded.</Empty>}
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {section === "pipeline" && (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <Card><CardContent className="pt-6"><p className="text-sm text-muted-foreground">Open opportunities</p><p className="mt-1 text-2xl font-bold">{openDeals.length}</p></CardContent></Card>
              <Card><CardContent className="pt-6"><p className="text-sm text-muted-foreground">Open value</p><p className="mt-1 text-2xl font-bold">{money(openDeals.reduce((total, deal) => total + deal.value, 0))}</p></CardContent></Card>
              <Card><CardContent className="pt-6"><p className="text-sm text-muted-foreground">Won this period</p><p className="mt-1 text-2xl font-bold">{overviewQuery.data?.wonDeals ?? 0}</p></CardContent></Card>
            </div>
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Pipeline</CardTitle>
                  <Select value={selectedPipeline ? String(selectedPipeline.id) : ""} onValueChange={(value) => { setSelectedPipelineId(value); setSelectedStage("all"); setDealForm({ ...dealForm, stageId: "" }); }}>
                    <SelectTrigger className="w-48"><SelectValue placeholder="Choose pipeline" /></SelectTrigger>
                    <SelectContent>{pipelines.filter((pipeline) => !pipeline.isArchived).map((pipeline) => <SelectItem key={pipeline.id} value={String(pipeline.id)}>{pipeline.name}</SelectItem>)}</SelectContent>
                  </Select>
                  <Input className="w-48" placeholder="Search deals" value={dealSearch} onChange={(event) => setDealSearch(event.target.value)} />
                  <Select value={selectedStage} onValueChange={setSelectedStage}>
                    <SelectTrigger className="w-44"><SelectValue placeholder="All stages" /></SelectTrigger>
                    <SelectContent><SelectItem value="all">All stages</SelectItem>{pipelineStages.map((stage) => <SelectItem key={stage.id} value={String(stage.id)}>{stage.name}</SelectItem>)}</SelectContent>
                  </Select>
                  <Button variant="outline" size="sm" onClick={() => setShowClosedDeals((value) => !value)}>{showClosedDeals ? "Hide won/lost" : "Show won/lost"}</Button>
                  {leadership && <Button variant="outline" size="sm" onClick={() => setIncludeArchived((current) => !current)}>{includeArchived ? "Hide archived" : "Show archived"}</Button>}
                  {user?.role === "admin" && <Button variant="outline" size="sm" onClick={createPipeline}>New pipeline</Button>}
                  {user?.role === "admin" && selectedPipeline && <Button variant="outline" size="sm" onClick={renamePipeline}>Rename</Button>}
                  {user?.role === "admin" && selectedPipeline && <Button variant="outline" size="sm" onClick={addPipelineStage}>Add stage</Button>}
                </div>
              </CardHeader>
              <CardContent>
                {user?.role === "admin" && selectedPipeline && (
                  <div className="mb-4 flex flex-wrap gap-2 rounded-md border p-3">
                    <span className="mr-2 self-center text-sm font-medium">Manage stages:</span>
                    {pipelineStages.filter((stage) => stage.stageKind === "active").map((stage, index, activeStages) => (
                      <div key={stage.id} className="flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-sm">
                        <button type="button" className="font-medium hover:underline" onClick={() => {
                          const name = window.prompt("Stage name:", stage.name);
                          if (name?.trim()) mutation.mutate({ path: `/api/sales/pipelines/${selectedPipeline.id}/stages/${stage.id}`, method: "PATCH", data: { name: name.trim() } });
                        }}>{stage.name} · {stage.probability}%</button>
                        <Button type="button" variant="ghost" size="sm" disabled={index === 0} onClick={() => movePipelineStage(stage, -1)} aria-label={`Move ${stage.name} earlier`}>↑</Button>
                        <Button type="button" variant="ghost" size="sm" disabled={index === activeStages.length - 1} onClick={() => movePipelineStage(stage, 1)} aria-label={`Move ${stage.name} later`}>↓</Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => {
                          const probability = window.prompt("Stage probability (0–100):", String(stage.probability));
                          if (probability !== null && Number.isInteger(Number(probability)) && Number(probability) >= 0 && Number(probability) <= 100) {
                            mutation.mutate({ path: `/api/sales/pipelines/${selectedPipeline.id}/stages/${stage.id}`, method: "PATCH", data: { probability: Number(probability) } });
                          }
                        }}>%</Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => {
                          if (window.confirm(`Archive the unused stage “${stage.name}”?`)) mutation.mutate({ path: `/api/sales/pipelines/${selectedPipeline.id}/stages/${stage.id}/archive`, method: "PATCH", data: {} });
                        }}>Archive</Button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-4 overflow-x-auto pb-2">
                  {pipelineStages.filter((stage) => stage.stageKind === "active").map((stage) => {
                    const stageDeals = visibleDeals.filter((deal) =>
                      deal.pipelineStageId === stage.id && deal.stageKind === "active",
                    );
                    return (
                      <section
                        key={stage.id}
                        className="w-72 shrink-0 rounded-lg border bg-muted/30 p-3"
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => {
                          event.preventDefault();
                          const dealId = Number(event.dataTransfer.getData("text/plain"));
                          const deal = visibleDeals.find((item) => item.id === dealId);
                          if (deal) changeStage(deal, stage.id);
                        }}
                      >
                        <header className="mb-3 flex items-start justify-between gap-2">
                          <div><h2 className="font-semibold">{stage.name}</h2><p className="text-xs text-muted-foreground">{stageDeals.length} deals · {stage.probability}% probability</p></div>
                          <span className="text-sm font-semibold">{money(stageDeals.reduce((sum, deal) => sum + deal.value, 0))}</span>
                        </header>
                        <div className="min-h-24 space-y-3">
                          {stageDeals.map((deal) => (
                            <Card key={deal.id} draggable={!deal.isArchived && !deal.ownerArchived} onDragStart={(event) => { setDraggingDealId(deal.id); event.dataTransfer.setData("text/plain", String(deal.id)); }} onDragEnd={() => setDraggingDealId(null)} className="cursor-grab border-muted-foreground/20 active:cursor-grabbing">
                              <CardContent className="space-y-2 p-3 text-sm">
                                <div className="flex items-start justify-between gap-2"><button type="button" className="text-left font-semibold hover:underline" onClick={() => openDealDetails(deal)}>{deal.title}</button><Badge variant={deal.isArchived ? "secondary" : deal.stageKind === "won" ? "default" : deal.stageKind === "lost" ? "destructive" : "outline"}>{deal.isArchived ? "Archived" : deal.stageName}</Badge></div>
                                <Badge variant="secondary">{deal.label}</Badge>
                                <p className="text-base font-semibold">{money(deal.value)}</p>
                                <p className="text-muted-foreground">{deal.organization?.name ?? deal.customerLeadCompany?.name ?? "Customer"} · {deal.owner?.name ?? "Unknown owner"}</p>
                                {deal.stageRottingDays !== null && Date.now() - new Date(deal.stageEnteredAt).getTime() > deal.stageRottingDays * 86400000 && <Badge variant="destructive">Needs attention</Badge>}
                                <div className="flex flex-wrap gap-1 border-t pt-2">
                                  <Button variant="ghost" size="sm" onClick={() => setHistoryDeal(deal)}>History</Button>
                                  {leadership && <Button variant="ghost" size="sm" onClick={() => reassignDeal(deal)}>Reassign</Button>}
                                  {!deal.isArchived && !deal.ownerArchived && (
                                    <Select value={String(deal.pipelineStageId)} onValueChange={(value) => changeStage(deal, Number(value))}>
                                      <SelectTrigger className="h-8 min-w-32 flex-1"><SelectValue /></SelectTrigger>
                                      <SelectContent>{pipelines.find((pipeline) => pipeline.id === deal.pipelineId)?.stages.filter((item) => !item.isArchived && item.stageKind === "active").map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}</SelectContent>
                                    </Select>
                                  )}
                                  {leadership && !deal.isArchived && <Button variant="ghost" size="sm" onClick={() => archiveDeal(deal)}>Archive</Button>}
                                </div>
                              </CardContent>
                            </Card>
                          ))}
                          {!stageDeals.length && <p className="py-5 text-center text-xs text-muted-foreground">Drop a deal here</p>}
                        </div>
                      </section>
                    );
                  })}
                  {!selectedPipeline && <Empty>Create or select a pipeline to get started.</Empty>}
                </div>
                <div className={`sticky bottom-3 z-10 mt-4 grid gap-2 rounded-lg border bg-background/95 p-3 shadow-lg ${leadership ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
                  {leadership && <div onDragOver={(event) => event.preventDefault()} onDrop={(event) => dropDealAction(event, "delete")} className="flex min-h-14 cursor-pointer flex-col items-center justify-center rounded-md bg-muted px-3 py-2 text-sm font-bold">
                    <span>DELETE</span><span className="text-xs font-normal text-muted-foreground">Archive deal</span>
                  </div>}
                  <div onDragOver={(event) => event.preventDefault()} onDrop={(event) => dropDealAction(event, "lost")} className="flex min-h-14 cursor-pointer flex-col items-center justify-center rounded-md bg-destructive px-3 py-2 text-sm font-bold text-destructive-foreground">
                    <span>LOST</span><span className="text-xs font-normal">Close without creating a customer</span>
                  </div>
                  <div onDragOver={(event) => event.preventDefault()} onDrop={(event) => dropDealAction(event, "won")} className="flex min-h-14 cursor-pointer flex-col items-center justify-center rounded-md bg-primary px-3 py-2 text-sm font-bold text-primary-foreground">
                    <span>WON</span><span className="text-xs font-normal">Create / link customer</span>
                  </div>
                  <div onDragOver={(event) => event.preventDefault()} onDrop={(event) => dropDealAction(event, "move")} className="rounded-md border px-3 py-2 text-center">
                    <span className="text-sm font-bold">MOVE TO</span>
                    {moveDealId ? <div className="mt-2 flex flex-wrap justify-center gap-1">
                      {pipelines.find((pipeline) => pipeline.id === deals.find((deal) => deal.id === moveDealId)?.pipelineId)?.stages.filter((stage) => stage.stageKind === "active" && !stage.isArchived).map((stage) => <Button key={stage.id} type="button" size="sm" variant="outline" onClick={() => { const deal = deals.find((item) => item.id === moveDealId); if (deal) changeStage(deal, stage.id); setMoveDealId(null); }}>{stage.name}</Button>)}
                      <Button type="button" size="sm" variant="ghost" onClick={() => setMoveDealId(null)}>Cancel</Button>
                    </div> : <span className="block text-xs text-muted-foreground">Drop a deal here, then choose its active stage</span>}
                  </div>
                </div>
                {showClosedDeals && (
                  <div className="mt-6 rounded-md border">
                    <div className="border-b p-3 font-semibold">Won / Lost deals</div>
                    {visibleDeals.filter((deal) => deal.stageKind !== "active").length ? visibleDeals.filter((deal) => deal.stageKind !== "active").map((deal) => (
                      <div key={deal.id} className="flex flex-wrap items-center justify-between gap-3 border-b p-3 last:border-b-0">
                        <button type="button" className="text-left font-medium hover:underline" onClick={() => openDealDetails(deal)}>{deal.title}</button>
                        <span className="text-sm text-muted-foreground">{deal.organization?.name ?? deal.customerLeadCompany?.name ?? "Customer Lead"} · {money(deal.value)}</span>
                        <Badge variant={deal.stageKind === "won" ? "default" : "destructive"}>{deal.stageName}</Badge>
                      </div>
                    )) : <p className="p-3 text-sm text-muted-foreground">No Won or Lost deals match the current filters.</p>}
                  </div>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle><span className="inline-flex items-center gap-2"><Plus className="h-4 w-4" /> Create a deal</span></CardTitle></CardHeader>
              <CardContent>
                <form className="grid gap-4 md:grid-cols-2 xl:grid-cols-6" onSubmit={createDeal}>
                  <div className="space-y-2 xl:col-span-2"><Label>Deal title</Label><Input required value={dealForm.title} onChange={(event) => setDealForm({ ...dealForm, title: event.target.value })} /></div>
                  <div className="space-y-2"><Label>Existing Customers</Label><Select value={dealForm.organizationId} onValueChange={(value) => setDealForm({ ...dealForm, organizationId: value, customerLeadCompanyId: "" })}><SelectTrigger><SelectValue placeholder="Choose Organisation" /></SelectTrigger><SelectContent>{options?.organizations.map((org) => <SelectItem key={org.id} value={String(org.id)}>{org.name}</SelectItem>)}</SelectContent></Select></div>
                  <div className="space-y-2"><Label>Customer Leads</Label><Select value={dealForm.customerLeadCompanyId} onValueChange={(value) => setDealForm({ ...dealForm, customerLeadCompanyId: value, organizationId: "" })}><SelectTrigger><SelectValue placeholder="Choose Prospect Company" /></SelectTrigger><SelectContent>{options?.customerLeadCompanies.map((company) => <SelectItem key={company.id} value={String(company.id)}>{company.name}</SelectItem>)}</SelectContent></Select></div>
                  <div className="space-y-2"><Label>Pipeline</Label><Select value={selectedPipeline ? String(selectedPipeline.id) : ""} onValueChange={(value) => { setSelectedPipelineId(value); setDealForm({ ...dealForm, stageId: "" }); }}><SelectTrigger><SelectValue placeholder="Choose pipeline" /></SelectTrigger><SelectContent>{pipelines.filter((pipeline) => !pipeline.isArchived).map((pipeline) => <SelectItem key={pipeline.id} value={String(pipeline.id)}>{pipeline.name}</SelectItem>)}</SelectContent></Select></div>
                  <div className="space-y-2"><Label>Pipeline stage</Label><Select value={dealForm.stageId || String(pipelineStages.find((stage) => stage.stageKind === "active")?.id ?? "")} onValueChange={(stageId) => setDealForm({ ...dealForm, stageId })}><SelectTrigger><SelectValue placeholder="Choose active stage" /></SelectTrigger><SelectContent>{pipelineStages.filter((stage) => stage.stageKind === "active").map((stage) => <SelectItem key={stage.id} value={String(stage.id)}>{stage.name} · {stage.probability}%</SelectItem>)}</SelectContent></Select><p className="text-xs text-muted-foreground">Probability: {pipelineStages.find((stage) => stage.id === Number(dealForm.stageId))?.probability ?? pipelineStages.find((stage) => stage.stageKind === "active")?.probability ?? 0}% (set by stage)</p></div>
                  <div className="space-y-2"><Label>Label</Label><Select value={dealForm.label} onValueChange={(label) => setDealForm({ ...dealForm, label })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="New">New</SelectItem><SelectItem value="Warm Lead">Warm Lead</SelectItem><SelectItem value="Hot">Hot</SelectItem></SelectContent></Select></div>
                  {!salesperson && <div className="space-y-2"><Label>Owner</Label><Select value={dealForm.ownerAgentId} onValueChange={(value) => setDealForm({ ...dealForm, ownerAgentId: value })}><SelectTrigger><SelectValue placeholder="Required if not a salesperson" /></SelectTrigger><SelectContent>{options?.agents.map((agent) => <SelectItem key={agent.id} value={String(agent.id)}>{agent.name}</SelectItem>)}</SelectContent></Select></div>}
                  <div className="space-y-2"><Label>Number of vehicles</Label><Input type="number" required min="0" step="1" value={dealForm.vehicleCount} onChange={(event) => setDealForm({ ...dealForm, vehicleCount: event.target.value })} /></div>
                  <div className="space-y-2">
                    <Label>Deal value (ZAR, excl. VAT)</Label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={dealForm.value}
                      readOnly={calculatePricedStockTotal(dealForm.stockAllocations, options?.stockItems ?? []) !== null}
                      onChange={(event) => setDealForm({ ...dealForm, value: event.target.value })}
                    />
                    <p className="text-xs text-muted-foreground">
                      {calculatePricedStockTotal(dealForm.stockAllocations, options?.stockItems ?? []) !== null
                        ? "Calculated from selected CRM catalog items and quantities."
                        : "This is an estimate until all selected items have fixed CRM catalog prices."}
                    </p>
                  </div>
                  <div className="space-y-2"><Label>Expected close</Label><Input type="date" value={dealForm.expectedCloseDate} onChange={(event) => setDealForm({ ...dealForm, expectedCloseDate: event.target.value })} /></div>
                  <div className="space-y-2 md:col-span-2 xl:col-span-6"><StockAllocationFields items={options?.stockItems ?? []} rows={dealForm.stockAllocations} onChange={updateDealStockAllocations} /></div>
                  <div className="flex items-end"><Button type="submit" disabled={mutation.isPending || (!dealForm.organizationId && !dealForm.customerLeadCompanyId) || (!salesperson && !dealForm.ownerAgentId) || !isValidCount(dealForm.vehicleCount) || !dealForm.stockAllocations.length || !areStockRowsValid(dealForm.stockAllocations)}><Plus className="mr-2 h-4 w-4" /> Create deal</Button></div>
                </form>
              </CardContent>
            </Card>
          </div>
        )}

        {section === "leads" && (
          <div className="space-y-6">
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
                <div><CardTitle>Leads Inbox</CardTitle><p className="mt-1 text-sm text-muted-foreground">Prospects stay separate from customers until a linked deal is Won.</p></div>
                <div className="flex items-center gap-2">
                  <div className="relative"><Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="pl-8" placeholder="Search leads" value={leadSearch} onChange={(event) => setLeadSearch(event.target.value)} /></div>
                  <Select value={leadStatusFilter} onValueChange={(value) => setLeadStatusFilter(leadStatuses.find((status) => status === value) ?? "all")}>
                    <SelectTrigger className="w-48" aria-label="Filter Leads by Status"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Lead Statuses</SelectItem>
                        {leadStatuses.map((status) => <SelectItem key={status} value={status}>{status}</SelectItem>)}
                      </SelectContent>
                  </Select>
                  <Button type="button" onClick={() => setLeadFormOpen(true)}><Plus className="mr-2 h-4 w-4" /> Add Lead</Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {leads.map((lead) => (
                  <div key={lead.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
                    <div className="min-w-52 flex-1">
                      <button type="button" className="font-semibold hover:underline" onClick={() => setSelectedLead(lead)}>
                        {lead.customerLeadCompany?.name || lead.company || "No company"}
                      </button>
                      <p className="text-sm text-muted-foreground">
                        {lead.name} · {lead.email || "No email"} · {lead.owner?.name || "Unknown owner"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {[lead.cellphone && `Cell: ${lead.cellphone}`, lead.landline && `Landline: ${lead.landline}`].filter(Boolean).join(" · ") || "No phone numbers"} · {lead.vehicleCountEstimate === null ? "Vehicles: not estimated" : `${lead.vehicleCountEstimate} vehicles estimated`} · {lead.activityCount} interactions{lead.lastActivityAt ? ` · Last ${dateLabel(lead.lastActivityAt)}` : ""}
                      </p>
                    </div>
                    <Select value={lead.status} onValueChange={(value) => updateLeadStatus(lead, value as Lead["status"])} disabled={lead.status === "converted"}>
                      <SelectTrigger className="w-48"><SelectValue /></SelectTrigger><SelectContent>{["new", "contacted", "qualified", "disqualified"].map((status) => <SelectItem key={status} value={status}>{status}</SelectItem>)}{lead.status === "converted" && <SelectItem value="converted" disabled>Converted · Customer created</SelectItem>}</SelectContent>
                    </Select>
                    <Button type="button" variant="outline" onClick={() => setSelectedLead(lead)}>Open lead</Button>
                  </div>
                ))}
                {!leads.length && <Empty>No Leads match these filters.</Empty>}
              </CardContent>
            </Card>
          </div>
        )}

        {section === "deals" && (
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
              <CardTitle>Deals</CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <Input placeholder="Search Title or Organisation" value={dealSearch} onChange={(event) => setDealSearch(event.target.value)} />
                <Button type="button" variant="outline" size="sm" onClick={exportDeals}><Download className="mr-2 h-4 w-4" /> Export</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => { setImportOpen(true); setImportRows([]); setImportValidation(null); }}><Upload className="mr-2 h-4 w-4" /> Import</Button>
                <Button type="button" variant="outline" size="sm" disabled={!selectedDealIds.length} onClick={() => setBulkEditOpen((open) => !open)}>Bulk edit ({selectedDealIds.length})</Button>
                <Button type="button" variant="destructive" size="sm" disabled={!selectedDealIds.length || mutation.isPending} onClick={bulkArchiveDeals}>Archive selected ({selectedDealIds.length})</Button>
              </div>
            </CardHeader>
            {bulkEditOpen && selectedDealIds.length > 0 && (
              <form className="mx-6 mb-4 grid gap-3 rounded-md border p-4 md:grid-cols-2 xl:grid-cols-4" onSubmit={bulkUpdateDeals}>
                {user?.role === "admin" || user?.role === "supervisor" ? (
                  <div className="space-y-2"><Label>New owner</Label><Select value={bulkEditForm.ownerAgentId} onValueChange={(ownerAgentId) => setBulkEditForm({ ...bulkEditForm, ownerAgentId })}><SelectTrigger><SelectValue placeholder="Keep current owners" /></SelectTrigger><SelectContent>{options?.agents.map((agent) => <SelectItem key={agent.id} value={String(agent.id)}>{agent.name}</SelectItem>)}</SelectContent></Select></div>
                ) : null}
                <div className="space-y-2"><Label>Stage</Label><Select value={bulkEditForm.stageId} onValueChange={(stageId) => setBulkEditForm({ ...bulkEditForm, stageId })}><SelectTrigger><SelectValue placeholder={bulkPipelineIds.length === 1 ? "Keep current stages" : "Select deals from one pipeline"} /></SelectTrigger><SelectContent>{bulkStages.map((stage) => <SelectItem key={stage.id} value={String(stage.id)}>{stage.name}</SelectItem>)}</SelectContent></Select></div>
                <div className="space-y-2"><Label>Value (ZAR)</Label><Input type="number" min="0" step="0.01" placeholder="Keep current values" value={bulkEditForm.value} onChange={(event) => setBulkEditForm({ ...bulkEditForm, value: event.target.value })} /></div>
                <div className="space-y-2 md:col-span-2 xl:col-span-4"><Label>Reason (required for owner changes or moving a deal backward)</Label><Textarea rows={2} value={bulkEditForm.reason} onChange={(event) => setBulkEditForm({ ...bulkEditForm, reason: event.target.value })} /></div>
                <div className="flex gap-2 md:col-span-2 xl:col-span-4"><Button type="submit" disabled={mutation.isPending || !selectedDealIds.length}>Apply to {selectedDealIds.length} deals</Button><Button type="button" variant="outline" onClick={() => setBulkEditOpen(false)}>Cancel</Button></div>
              </form>
            )}
            <CardContent className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="p-2"><input type="checkbox" aria-label="Select all visible deals" checked={dealListRows.length > 0 && dealListRows.every((deal) => selectedDealIds.includes(deal.id))} onChange={(event) => setSelectedDealIds(event.target.checked ? dealListRows.map((deal) => deal.id) : [])} /></th>
                    <th className="p-2">Deal</th><th className="p-2">Organisation</th><th className="p-2">Vehicles</th><th className="p-2">Pipeline / Stage</th><th className="p-2">Value</th><th className="p-2">Owner</th><th className="p-2">Expected Close</th>
                  </tr>
                </thead>
                <tbody>
                  {dealListRows.map((deal) => (
                    <tr key={deal.id} className="border-b last:border-0">
                      <td className="p-2"><input type="checkbox" aria-label={`Select ${deal.title}`} checked={selectedDealIds.includes(deal.id)} onChange={(event) => setSelectedDealIds((current) => event.target.checked ? [...new Set([...current, deal.id])] : current.filter((id) => id !== deal.id))} /></td>
                      <td className="p-2"><button type="button" className="font-medium hover:underline" onClick={() => openDealDetails(deal)}>{deal.title}</button>{deal.isArchived && <Badge className="ml-2" variant="secondary">Archived</Badge>}</td>
                      <td className="p-2">{deal.organization?.name ?? deal.customerLeadCompany?.name ?? "—"}</td><td className="p-2">{deal.vehicleCount}</td><td className="p-2">{deal.pipeline?.name ?? "—"} · {deal.stageName}</td><td className="p-2">{money(deal.value)}</td><td className="p-2">{deal.owner?.name ?? "—"}</td><td className="p-2">{dateLabel(deal.expectedCloseDate)}</td>
                    </tr>
                  ))}
                  {!dealListRows.length && <tr><td colSpan={8}><Empty>No deals match this search.</Empty></td></tr>}
                </tbody>
              </table>
            </CardContent>
          </Card>
        )}

        {section === "stock" && (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>CRM Stock &amp; Price List</CardTitle>
                <p className="text-sm text-muted-foreground">
                  Independent CRM catalog imported from the 2026 Orion price list. Existing SupportDesk stock and balances are not shared. Physical item balances start at zero; services, monthly charges, and data fees are listed for pricing only.
                </p>
              </CardHeader>
              <CardContent>
                {crmStockQuery.data?.data.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[900px] border-collapse text-sm">
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th className="p-3 font-medium">Code</th>
                          <th className="p-3 font-medium">Description</th>
                          <th className="p-3 font-medium">Category</th>
                          <th className="p-3 font-medium">Type</th>
                          <th className="p-3 text-right font-medium">On hand</th>
                          <th className="p-3 text-right font-medium">Unit price excl. VAT</th>
                          <th className="p-3 font-medium">Status</th>
                          <th className="p-3 text-right font-medium">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {crmStockQuery.data.data.map((item) => (
                          <tr key={item.id} className="border-b last:border-0">
                            <td className="p-3 font-mono text-xs">{item.code}</td>
                            <td className="p-3 font-medium">{item.name}</td>
                            <td className="p-3">{item.category}</td>
                            <td className="p-3 capitalize">{item.itemType}</td>
                            <td className="p-3 text-right tabular-nums">
                              {item.itemType === "physical" && !item.isDiscontinued ? `${item.quantityOnHand} ${item.unit}` : "—"}
                            </td>
                            <td className="p-3 text-right tabular-nums">{priceExclVat(item)}</td>
                            <td className="p-3">
                              <Badge variant={item.isDiscontinued ? "destructive" : "secondary"}>
                                {item.isDiscontinued ? "Discontinued" : item.priceStatus === "on_request" ? "Price on request" : item.priceStatus === "not_listed" ? "Price not listed" : "Active"}
                              </Badge>
                            </td>
                            <td className="p-3 text-right">
                              <div className="flex justify-end gap-2">
                                {item.itemType === "physical" && !item.isDiscontinued ? (
                                  <Button type="button" variant="outline" size="sm" onClick={() => {
                                    setStockAdjustItem(item);
                                    setStockAdjustForm({ quantityDelta: "", reason: "" });
                                  }}>Adjust stock</Button>
                                ) : null}
                                {(user?.role === "admin" || user?.role === "supervisor") && !item.isDiscontinued ? (
                                  <Button type="button" variant="outline" size="sm" onClick={() => {
                                    setStockPriceItem(item);
                                    setStockPriceForm({
                                      priceStatus: item.priceStatus,
                                      unitPriceExclVat: item.unitPriceExclVat?.toFixed(2) ?? "",
                                      reason: "",
                                    });
                                  }}>Adjust price</Button>
                                ) : null}
                                {item.isDiscontinued || (item.itemType !== "physical" && user?.role !== "admin" && user?.role !== "supervisor")
                                  ? "—"
                                  : null}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty>{crmStockQuery.isLoading ? "Loading CRM stock catalog…" : "No CRM stock items were found."}</Empty>
                )}
              </CardContent>
            </Card>

            <Dialog open={Boolean(stockAdjustItem)} onOpenChange={(open) => {
              if (!open) setStockAdjustItem(null);
            }}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Adjust CRM Stock</DialogTitle>
                  <DialogDescription>
                    {stockAdjustItem ? `${stockAdjustItem.code} · ${stockAdjustItem.name} · current balance ${stockAdjustItem.quantityOnHand}` : ""}
                  </DialogDescription>
                </DialogHeader>
                <form className="space-y-4" onSubmit={adjustCrmStock}>
                  <div className="space-y-2">
                    <Label htmlFor="crm-stock-quantity-delta">Quantity change</Label>
                    <Input
                      id="crm-stock-quantity-delta"
                      type="number"
                      step="1"
                      required
                      placeholder="Positive to add, negative to remove"
                      value={stockAdjustForm.quantityDelta}
                      onChange={(event) => setStockAdjustForm({ ...stockAdjustForm, quantityDelta: event.target.value })}
                    />
                    <p className="text-xs text-muted-foreground">The balance cannot go below zero. This change and its reason are recorded in CRM stock history.</p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="crm-stock-adjustment-reason">Reason</Label>
                    <Textarea
                      id="crm-stock-adjustment-reason"
                      required
                      maxLength={500}
                      value={stockAdjustForm.reason}
                      onChange={(event) => setStockAdjustForm({ ...stockAdjustForm, reason: event.target.value })}
                    />
                  </div>
                  <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => setStockAdjustItem(null)}>Cancel</Button>
                    <Button type="submit" disabled={mutation.isPending || !Number.isSafeInteger(Number(stockAdjustForm.quantityDelta)) || Number(stockAdjustForm.quantityDelta) === 0 || !stockAdjustForm.reason.trim()}>Save adjustment</Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>

            <Dialog open={Boolean(stockPriceItem)} onOpenChange={(open) => {
              if (!open) setStockPriceItem(null);
            }}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Adjust Selling Price</DialogTitle>
                  <DialogDescription>
                    {stockPriceItem
                      ? `${stockPriceItem.code} · ${stockPriceItem.name} · current ${priceExclVat(stockPriceItem)} (excl. VAT)`
                      : ""}
                  </DialogDescription>
                </DialogHeader>
                <form className="space-y-4" onSubmit={updateCrmStockPrice}>
                  <div className="space-y-2">
                    <Label htmlFor="crm-stock-price-status">Price status</Label>
                    <Select
                      value={stockPriceForm.priceStatus}
                      onValueChange={(value: CrmPriceStatus) => setStockPriceForm((current) => ({
                        ...current,
                        priceStatus: value,
                        unitPriceExclVat: value === "fixed" ? current.unitPriceExclVat : "",
                      }))}
                    >
                      <SelectTrigger id="crm-stock-price-status"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="fixed">Fixed price</SelectItem>
                        <SelectItem value="on_request">Price on request</SelectItem>
                        <SelectItem value="not_listed">Price not listed</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {stockPriceForm.priceStatus === "fixed" ? (
                    <div className="space-y-2">
                      <Label htmlFor="crm-stock-unit-price">Selling price excl. VAT (ZAR)</Label>
                      <Input
                        id="crm-stock-unit-price"
                        type="number"
                        min="0"
                        max="9999999999.99"
                        step="0.01"
                        required
                        value={stockPriceForm.unitPriceExclVat}
                        onChange={(event) => setStockPriceForm((current) => ({
                          ...current,
                          unitPriceExclVat: event.target.value,
                        }))}
                      />
                    </div>
                  ) : null}
                  <div className="space-y-2">
                    <Label htmlFor="crm-stock-price-reason">Reason for change</Label>
                    <Textarea
                      id="crm-stock-price-reason"
                      required
                      maxLength={500}
                      value={stockPriceForm.reason}
                      onChange={(event) => setStockPriceForm((current) => ({
                        ...current,
                        reason: event.target.value,
                      }))}
                    />
                    <p className="text-xs text-muted-foreground">
                      Price changes are recorded with the previous and new values and the user making the change.
                    </p>
                  </div>
                  <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => setStockPriceItem(null)}>Cancel</Button>
                    <Button
                      type="submit"
                      disabled={
                        mutation.isPending
                        || !stockPriceForm.reason.trim()
                        || (stockPriceForm.priceStatus === "fixed"
                          && (!stockPriceForm.unitPriceExclVat
                            || !Number.isFinite(Number(stockPriceForm.unitPriceExclVat))
                            || Number(stockPriceForm.unitPriceExclVat) < 0
                            || Number(stockPriceForm.unitPriceExclVat) > 9999999999.99
                            || Math.abs(Number(stockPriceForm.unitPriceExclVat) * 100
                              - Math.round(Number(stockPriceForm.unitPriceExclVat) * 100)) >= 0.000001))
                      }
                    >
                      Save price
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        )}

        {section === "activities" && (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(320px,0.7fr)]">
            <Card>
              <CardHeader><CardTitle>Activity Timeline</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                {activities.map((activity) => (
                  <div key={activity.id} className="border-l-2 border-primary/30 pl-4">
                    <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold capitalize">{activity.subject || activity.activityType.replace("_", " ")}</p><span className="text-xs text-muted-foreground">{dateLabel(activity.occurredAt)}</span></div>
                    <p className="text-sm text-muted-foreground">{activityCompanyName(activity)}{activity.salesperson?.name ? ` · ${activity.salesperson.name}` : ""}</p>
                    {activity.notes && <p className="mt-2 text-sm">{activity.notes}</p>}
                    {activity.nextStep && <p className="mt-2 text-sm"><strong>Next:</strong> {activity.nextStep} · due {dateLabel(activity.nextStepDueAt)}</p>}
                  </div>
                ))}
                {!activities.length && <Empty>No activities recorded yet.</Empty>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Log an Activity</CardTitle></CardHeader>
              <CardContent>
                <form className="space-y-4" onSubmit={createActivity}>
                  <div className="space-y-2"><Label>Customer</Label><Select value={activityForm.organizationId} onValueChange={(value) => setActivityForm({ ...activityForm, organizationId: value, dealId: "" })}><SelectTrigger><SelectValue placeholder="Choose Organisation" /></SelectTrigger><SelectContent>{options?.organizations.map((org) => <SelectItem key={org.id} value={String(org.id)}>{org.name}</SelectItem>)}</SelectContent></Select></div>
                  <div className="space-y-2"><Label>Related deal (optional)</Label><Select value={activityForm.dealId || "none"} onValueChange={(value) => {
                    const selected = openDeals.find((deal) => deal.id === Number(value));
                    setActivityForm({ ...activityForm, dealId: value === "none" ? "" : value, ...(selected ? { organizationId: selected.organizationId ? String(selected.organizationId) : "" } : {}) });
                  }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No deal</SelectItem>{openDeals.filter((deal) => !activityForm.organizationId || deal.organizationId === Number(activityForm.organizationId)).map((deal) => <SelectItem key={deal.id} value={String(deal.id)}>{deal.title}</SelectItem>)}</SelectContent></Select></div>
                  {!salesperson && <div className="space-y-2"><Label>Salesperson</Label><Select value={activityForm.salespersonAgentId} onValueChange={(value) => setActivityForm({ ...activityForm, salespersonAgentId: value })}><SelectTrigger><SelectValue placeholder="Choose salesperson" /></SelectTrigger><SelectContent>{options?.agents.map((agent) => <SelectItem key={agent.id} value={String(agent.id)}>{agent.name}</SelectItem>)}</SelectContent></Select></div>}
                  <div className="space-y-2"><Label>Type</Label><Select value={activityForm.activityType} onValueChange={(value) => setActivityForm({ ...activityForm, activityType: value })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["call", "meeting", "email", "whatsapp", "site_visit", "follow_up", "quote_sent"].map((item) => <SelectItem key={item} value={item}>{item.replace("_", " ")}</SelectItem>)}</SelectContent></Select></div>
                  <div className="space-y-2"><Label>Subject</Label><Input value={activityForm.subject} onChange={(event) => setActivityForm({ ...activityForm, subject: event.target.value })} /></div>
                  <div className="space-y-2"><Label>Notes</Label><Textarea value={activityForm.notes} onChange={(event) => setActivityForm({ ...activityForm, notes: event.target.value })} rows={3} /></div>
                  <div className="space-y-2"><Label>Next step</Label><Input value={activityForm.nextStep} onChange={(event) => setActivityForm({ ...activityForm, nextStep: event.target.value })} /></div>
                  <div className="space-y-2"><Label>Next step due (SAST)</Label><Input type="datetime-local" value={activityForm.nextStepDueAt} onChange={(event) => setActivityForm({ ...activityForm, nextStepDueAt: event.target.value })} /></div>
                  <Button type="submit" disabled={mutation.isPending || !activityFormValid}>Save activity</Button>
                </form>
              </CardContent>
            </Card>
          </div>
        )}

        {section === "mail" && (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Personal Mailbox</CardTitle>
                <p className="text-sm text-muted-foreground">
                  Each Agent connects their own Orion mailbox. CRM Mail reads and sends as that mailbox; it does not move or delete messages in Orion webmail or Outlook.
                </p>
              </CardHeader>
              <CardContent>
                {!mailStatusQuery.data?.data.hasSalespersonProfile ? (
                  <p className="text-sm text-muted-foreground">An active SalesDesk Agent profile is required to connect a personal mailbox.</p>
                ) : (
                  <form className="space-y-4" onSubmit={saveMailAccount}>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2"><Label>Mailbox email address</Label><Input type="email" required autoComplete="email" value={mailAccountForm.emailAddress} onChange={(event) => setMailAccountForm({ ...mailAccountForm, emailAddress: event.target.value })} /></div>
                      <div className="space-y-2"><Label>SMTP username</Label><Input required autoComplete="username" value={mailAccountForm.smtpUsername} onChange={(event) => setMailAccountForm({ ...mailAccountForm, smtpUsername: event.target.value })} /></div>
                      <div className="space-y-2"><Label>SMTP password or app password</Label><Input type="password" required autoComplete="new-password" value={mailAccountForm.smtpPassword} onChange={(event) => setMailAccountForm({ ...mailAccountForm, smtpPassword: event.target.value })} /></div>
                      <div className="space-y-2"><Label>IMAP username</Label><Input required autoComplete="username" value={mailAccountForm.imapUsername} onChange={(event) => setMailAccountForm({ ...mailAccountForm, imapUsername: event.target.value })} /></div>
                      <div className="space-y-2"><Label>IMAP password or app password</Label><Input type="password" required autoComplete="new-password" value={mailAccountForm.imapPassword} onChange={(event) => setMailAccountForm({ ...mailAccountForm, imapPassword: event.target.value })} /></div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Passwords are stored encrypted and never shown again. Re-enter both passwords when changing mailbox settings.
                      {mailStatusQuery.data.data.mailboxConfigured && " Existing messages remain with this Agent if the mailbox is disconnected."}
                    </p>
                    {(!mailStatusQuery.data.data.smtpServerConfigured || !mailStatusQuery.data.data.imapServerConfigured || !mailStatusQuery.data.data.encryptionConfigured) && (
                      <p role="status" className="text-sm text-amber-700">The administrator must configure CRM SMTP/IMAP server settings and the credential encryption key before a mailbox can be saved.</p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button type="submit" disabled={mutation.isPending || !mailStatusQuery.data.data.smtpServerConfigured || !mailStatusQuery.data.data.imapServerConfigured || !mailStatusQuery.data.data.encryptionConfigured}>
                        {mailStatusQuery.data.data.mailboxConfigured ? "Update mailbox settings" : "Save mailbox settings"}
                      </Button>
                      {mailStatusQuery.data.data.mailboxConfigured && <Button type="button" variant="outline" onClick={disconnectMailAccount} disabled={mutation.isPending}>Disconnect mailbox</Button>}
                    </div>
                  </form>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle>CRM Mail</CardTitle>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {mailStatusQuery.data?.data.emailAddress ? `Mailbox configured as ${mailStatusQuery.data.data.emailAddress}` : "No personal mailbox configured"}
                    {mailStatusQuery.data?.data.imapMailbox ? ` · Folder ${mailStatusQuery.data.data.imapMailbox}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" onClick={syncMail} disabled={mutation.isPending || !mailStatusQuery.data?.data.imapConfigured}>Sync inbox</Button>
                  <Button type="button" onClick={() => setComposeOpen(true)} disabled={!mailStatusQuery.data?.data.smtpConfigured}><Plus className="mr-2 h-4 w-4" />Compose</Button>
                </div>
              </CardHeader>
              <CardContent>
                {!mailStatusQuery.data?.data.mailboxConfigured ? (
                  <p className="text-sm text-muted-foreground">Connect your personal mailbox above to view or send CRM email.</p>
                ) : (
                <div className="mb-4 flex gap-2">
                  {(["inbox", "sent", "draft"] as const).map((folder) => (
                    <Button key={folder} type="button" variant={mailFolder === folder ? "default" : "outline"} onClick={() => setMailFolder(folder)}>
                      {folder === "draft" ? "Drafts" : folder === "sent" ? "Sent" : "Inbox"}
                    </Button>
                  ))}
                </div>
                )}
                <div className="space-y-3">
                  {mailMessagesQuery.data?.data.map((message) => (
                    <div key={message.id} className={`rounded-md border p-4 ${message.folder === "inbox" && !message.isRead ? "border-primary/40 bg-primary/5" : ""}`}>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold">{message.subject}</p>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {message.folder === "inbox" ? `From ${message.fromAddress}` : `To ${message.toAddresses.join(", ")}`}
                            {message.sentAt || message.receivedAt ? ` · ${dateLabel((message.sentAt || message.receivedAt)!)} ` : ""}
                          </p>
                        </div>
                        {message.folder === "inbox" && (
                          <Button type="button" variant="outline" size="sm" onClick={() => mutation.mutate({ path: `/api/sales/mail/messages/${message.id}/read`, method: "PATCH", data: { isRead: !message.isRead }, successTitle: message.isRead ? "Marked unread" : "Marked read" })}>
                            {message.isRead ? "Unread" : "Read"}
                          </Button>
                        )}
                      </div>
                      {message.textBody && <p className="mt-3 whitespace-pre-wrap text-sm">{message.textBody}</p>}
                      <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
                        {message.dealId && <Badge variant="secondary">Linked deal #{message.dealId}</Badge>}
                        {message.leadId && <Badge variant="secondary">Linked lead #{message.leadId}</Badge>}
                        {message.organizationId && <Badge variant="secondary">Linked Organisation #{message.organizationId}</Badge>}
                      </div>
                    </div>
                  ))}
                  {!mailMessagesQuery.data?.data.length && <Empty>{`No messages in ${mailFolder === "draft" ? "Drafts" : mailFolder === "sent" ? "Sent" : "Inbox"}.`}</Empty>}
                </div>
              </CardContent>
            </Card>

            <Dialog open={composeOpen} onOpenChange={setComposeOpen}>
              <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
                <DialogHeader><DialogTitle>Compose CRM Email</DialogTitle><DialogDescription>Send from the configured Orion mailbox and optionally link the message to a deal, lead or organisation.</DialogDescription></DialogHeader>
                <form className="space-y-4" onSubmit={sendMail}>
                  <div className="space-y-2"><Label>To</Label><Input required placeholder="customer@example.com, another@example.com" value={mailForm.to} onChange={(event) => setMailForm({ ...mailForm, to: event.target.value })} /></div>
                  <div className="space-y-2"><Label>CC</Label><Input placeholder="Optional" value={mailForm.cc} onChange={(event) => setMailForm({ ...mailForm, cc: event.target.value })} /></div>
                  <div className="space-y-2"><Label>Subject</Label><Input value={mailForm.subject} onChange={(event) => setMailForm({ ...mailForm, subject: event.target.value })} /></div>
                  <div className="grid gap-3 md:grid-cols-3">
                    <div className="space-y-2"><Label>Link to deal</Label><Select value={mailForm.dealId || "none"} onValueChange={(value) => setMailForm({ ...mailForm, dealId: value === "none" ? "" : value })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No deal</SelectItem>{openDeals.map((deal) => <SelectItem key={deal.id} value={String(deal.id)}>{deal.title}</SelectItem>)}</SelectContent></Select></div>
                    <div className="space-y-2"><Label>Link to lead</Label><Select value={mailForm.leadId || "none"} onValueChange={(value) => setMailForm({ ...mailForm, leadId: value === "none" ? "" : value })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No lead</SelectItem>{leads.map((lead) => <SelectItem key={lead.id} value={String(lead.id)}>{lead.name}</SelectItem>)}</SelectContent></Select></div>
                    <div className="space-y-2"><Label>Link to Customer</Label><Select value={mailForm.organizationId || "none"} onValueChange={(value) => setMailForm({ ...mailForm, organizationId: value === "none" ? "" : value })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No Organisation</SelectItem>{options?.organizations.map((organization) => <SelectItem key={organization.id} value={String(organization.id)}>{organization.name}</SelectItem>)}</SelectContent></Select></div>
                  </div>
                  <div className="space-y-2"><Label>Message</Label><Textarea rows={10} value={mailForm.textBody} onChange={(event) => setMailForm({ ...mailForm, textBody: event.target.value })} /></div>
                  {mailTemplatesQuery.data?.data.length ? (
                    <div className="space-y-2"><Label>Template</Label><Select value="none" onValueChange={(value) => {
                      const template = mailTemplatesQuery.data?.data.find((item) => String(item.id) === value);
                      if (template) setMailForm({ ...mailForm, subject: template.subject, textBody: template.bodyText });
                    }}><SelectTrigger><SelectValue placeholder="Apply a template" /></SelectTrigger><SelectContent>{mailTemplatesQuery.data.data.map((template) => <SelectItem key={template.id} value={String(template.id)}>{template.name}</SelectItem>)}</SelectContent></Select></div>
                  ) : null}
                  <DialogFooter>
                    <Button type="button" variant="outline" onClick={saveDraft} disabled={mutation.isPending}>Save draft</Button>
                    <Button type="submit" disabled={mutation.isPending}>Send email</Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        )}

        {section === "calendar" && (
          <div className="space-y-6">
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle>{calendarMonthLabel}</CardTitle>
                  <p className="mt-1 text-sm text-muted-foreground">Follow-up due dates use South African time.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" onClick={() => {
                    const month = shiftMonth(calendarMonth, -1);
                    setCalendarMonth(month);
                    setSelectedCalendarDay(`${month}-01`);
                  }}>Previous</Button>
                  <Button type="button" variant="outline" onClick={() => {
                    setCalendarMonth(getSastMonthKey());
                    setSelectedCalendarDay(getSastDateKey());
                  }}>Today</Button>
                  <Button type="button" variant="outline" onClick={() => {
                    const month = shiftMonth(calendarMonth, 1);
                    setCalendarMonth(month);
                    setSelectedCalendarDay(`${month}-01`);
                  }}>Next</Button>
                  <Link href="/sales/activities" className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">Log Activity</Link>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground">
                  {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => <div key={day} className="py-2">{day}</div>)}
                </div>
                <div className="grid grid-cols-7 gap-1" role="grid" aria-label={`${calendarMonthLabel} follow-up calendar`}>
                  {calendarDates.map((date) => {
                    const events = calendarEventsByDate.get(date) ?? [];
                    const isCurrentMonth = date.startsWith(calendarMonth);
                    const isSelected = date === selectedCalendarDay;
                    return (
                      <button
                        key={date}
                        type="button"
                        role="gridcell"
                        aria-label={`${date}, ${events.length} follow-up${events.length === 1 ? "" : "s"}`}
                        aria-pressed={isSelected}
                        onClick={() => setSelectedCalendarDay(date)}
                        className={`min-h-20 rounded-md border p-1.5 text-left transition-colors sm:min-h-24 sm:p-2 ${
                          isSelected ? "border-primary ring-2 ring-primary/30" : "hover:bg-muted"
                        } ${isCurrentMonth ? "bg-card" : "bg-muted/40 text-muted-foreground"}`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold">{Number(date.slice(-2))}</span>
                          {events.length > 0 && <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">{events.length}</Badge>}
                        </div>
                        <div className="mt-1 hidden space-y-1 sm:block">
                          {events.slice(0, 2).map((activity) => (
                            <p key={activity.id} className="truncate rounded bg-primary/10 px-1 py-0.5 text-[10px] text-foreground">
                              {activity.nextStep}
                            </p>
                          ))}
                          {events.length > 2 && <p className="text-[10px] text-muted-foreground">+{events.length - 2} more</p>}
                        </div>
                      </button>
                    );
                  })}
                </div>
                {calendarQuery.data?.truncated && (
                  <p role="status" className="text-sm text-amber-700">This month has more than 500 follow-ups; narrow the salesperson filter to see a complete calendar.</p>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{selectedCalendarDayLabel}</CardTitle>
                <p className="text-sm text-muted-foreground">{selectedCalendarActivities.length} scheduled follow-up{selectedCalendarActivities.length === 1 ? "" : "s"}</p>
              </CardHeader>
              <CardContent className="space-y-3">
                {selectedCalendarActivities.map((activity) => {
                  const isOverdue = new Date(activity.nextStepDueAt!).getTime() < Date.now();
                  return (
                    <div key={activity.id} className="flex flex-wrap items-start justify-between gap-3 rounded-md border p-3">
                      <div className="min-w-0">
                        <p className="font-medium">{activity.nextStep}</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {activityCompanyName(activity)}
                          {activity.deal ? ` · ${activity.deal.title}` : ""}
                          {activity.salesperson?.name ? ` · ${activity.salesperson.name}` : ""}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">{dateTimeLabelSast(activity.nextStepDueAt!)}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={isOverdue ? "destructive" : "secondary"}>{isOverdue ? "Overdue" : "Upcoming"}</Badge>
                        {activity.deal && (
                          <Button type="button" variant="outline" size="sm" onClick={() => {
                            const deal = deals.find((item) => item.id === activity.dealId);
                            if (deal) setDetailsDeal(deal);
                          }}>Open deal</Button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {!selectedCalendarActivities.length && <Empty>No follow-ups are scheduled for this day.</Empty>}
              </CardContent>
            </Card>
          </div>
        )}

        {section === "goals" && (
          <div className="space-y-6">
            <Card>
              <CardHeader><CardTitle>Goal Progress · {periodLabels[period]}</CardTitle></CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {goals.map((goal) => (
                  <Card key={goal.id} className="border-muted-foreground/20">
                    <CardHeader><CardTitle className="text-base">{goal.agent?.name ?? "Archived salesperson"}</CardTitle><p className="text-sm text-muted-foreground">{dateLabel(goal.periodStart)} – {dateLabel(goal.periodEnd)}</p></CardHeader>
                    <CardContent className="space-y-3 text-sm">
                      <ProgressLine label="Activities" current={goal.progress.activities} target={goal.targetActivities} />
                      <ProgressLine label="Deals created" current={goal.progress.dealsCreated} target={goal.targetDealsCreated} />
                      <ProgressLine label="Deals won" current={goal.progress.dealsWon} target={goal.targetDealsWon} />
                      <ProgressLine label="Won value" current={goal.progress.valueWon} target={goal.targetValue} currency />
                    </CardContent>
                  </Card>
                ))}
                {!goals.length && <Empty>No goals are set for this period.</Empty>}
              </CardContent>
            </Card>
            {user?.role === "admin" && (
              <Card>
                <CardHeader><CardTitle>Set a Salesperson Goal</CardTitle><p className="text-sm text-muted-foreground">Goals are created by Admins only. Dates use the current period bounds returned by the API.</p></CardHeader>
                <CardContent>
                  <form className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5" onSubmit={createGoal}>
                    <div className="space-y-2"><Label>Salesperson</Label><Select value={goalForm.agentId} onValueChange={(value) => setGoalForm({ ...goalForm, agentId: value })}><SelectTrigger><SelectValue placeholder="Choose salesperson" /></SelectTrigger><SelectContent>{options?.agents.map((agent) => <SelectItem key={agent.id} value={String(agent.id)}>{agent.name}</SelectItem>)}</SelectContent></Select></div>
                    <TargetInput label="Activities" value={goalForm.targetActivities} onChange={(value) => setGoalForm({ ...goalForm, targetActivities: value })} />
                    <TargetInput label="Deals created" value={goalForm.targetDealsCreated} onChange={(value) => setGoalForm({ ...goalForm, targetDealsCreated: value })} />
                    <TargetInput label="Deals won" value={goalForm.targetDealsWon} onChange={(value) => setGoalForm({ ...goalForm, targetDealsWon: value })} />
                    <TargetInput label="Won value (ZAR)" value={goalForm.targetValue} onChange={(value) => setGoalForm({ ...goalForm, targetValue: value })} />
                    <div className="sm:col-span-2 xl:col-span-5"><Button type="submit" disabled={mutation.isPending || !goalForm.agentId || !overviewQuery.data}>Set goal</Button></div>
                  </form>
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {section === "insights" && report && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <Metric title="Deals created" value={report.summary.dealsCreated} />
              <Metric title="Deals won" value={report.summary.dealsWon} />
              <Metric title="Won value" value={money(report.summary.wonValue)} />
              <Metric title="Active pipeline value" value={money(report.summary.activePipelineValue)} />
              <Metric title="Weighted pipeline" value={money(report.summary.weightedPipelineValue)} />
              <Metric
                title="Win rate · latest close"
                value={report.summary.winRate === null ? "—" : `${Math.round(report.summary.winRate * 100)}%`}
                detail={`${report.summary.wonTransitions} won / ${report.summary.lostTransitions} lost`}
              />
            </div>
            <div className="grid gap-6 xl:grid-cols-2">
              <Card>
                <CardHeader><CardTitle>Active Pipeline by Stage</CardTitle><p className="text-sm text-muted-foreground">Current open deals and probability-weighted value.</p></CardHeader>
                <CardContent className="space-y-4">
                  {activeReportStages.map((stage) => (
                    <div key={stage.stageId} className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span className="font-medium">{stage.pipelineName} · {stage.stageName}</span>
                        <span>{stage.dealCount} · {money(stage.value)} · weighted {money(stage.weightedValue)}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${(stage.dealCount / maxReportStageDeals) * 100}%` }} />
                      </div>
                    </div>
                  ))}
                  {!activeReportStages.length && <Empty>No active pipeline stages are available.</Empty>}
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle>Activity Mix · {periodLabels[period]}</CardTitle><p className="text-sm text-muted-foreground">{report.summary.activities} activities recorded in this period.</p></CardHeader>
                <CardContent className="space-y-4">
                  {report.activityBreakdown.map((activity) => (
                    <div key={activity.activityType} className="space-y-1">
                      <div className="flex items-center justify-between text-sm"><span className="capitalize">{activity.activityType.replace("_", " ")}</span><span>{activity.total}</span></div>
                      <div className="h-2 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${(activity.total / maxActivityCount) * 100}%` }} />
                      </div>
                    </div>
                  ))}
                  {!report.activityBreakdown.length && <Empty>No activities were recorded in this period.</Empty>}
                </CardContent>
              </Card>
            </div>
            <Card>
              <CardHeader><CardTitle>Salesperson Performance</CardTitle><p className="text-sm text-muted-foreground">Period totals and current open pipeline, scoped to your SalesDesk access.</p></CardHeader>
              <CardContent className="overflow-x-auto">
                {report.agentPerformance.length ? (
                  <table className="w-full min-w-[700px] text-left text-sm">
                    <thead><tr className="border-b text-muted-foreground"><th className="py-2 pr-3 font-medium">Salesperson</th><th className="py-2 pr-3 font-medium">Activities</th><th className="py-2 pr-3 font-medium">Deals created</th><th className="py-2 pr-3 font-medium">Deals won</th><th className="py-2 pr-3 font-medium">Won value</th><th className="py-2 font-medium">Open pipeline</th></tr></thead>
                    <tbody>
                      {report.agentPerformance.map((agent) => (
                        <tr key={agent.agentId} className="border-b last:border-0">
                          <td className="py-3 pr-3 font-medium">{agent.name}{agent.isArchived && <Badge className="ml-2" variant="secondary">Archived</Badge>}</td>
                          <td className="py-3 pr-3">{agent.activities}</td>
                          <td className="py-3 pr-3">{agent.dealsCreated}</td>
                          <td className="py-3 pr-3">{agent.dealsWon}</td>
                          <td className="py-3 pr-3">{money(agent.wonValue)}</td>
                          <td className="py-3">{money(agent.activePipelineValue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : <Empty>No active salespeople are configured.</Empty>}
              </CardContent>
            </Card>
          </div>
        )}

        {section === "mobile" && (
          <div className="mx-auto max-w-xl space-y-5">
            <Card>
              <CardHeader><CardTitle>Quick Activity Entry</CardTitle><p className="text-sm text-muted-foreground">A compact view for logging work from a phone.</p></CardHeader>
              <CardContent>
                <form className="space-y-4" onSubmit={createActivity}>
                  <div className="space-y-2"><Label>Customer</Label><Select value={activityForm.organizationId} onValueChange={(value) => setActivityForm({ ...activityForm, organizationId: value, dealId: "" })}><SelectTrigger><SelectValue placeholder="Select Customer" /></SelectTrigger><SelectContent>{options?.organizations.map((org) => <SelectItem key={org.id} value={String(org.id)}>{org.name}</SelectItem>)}</SelectContent></Select></div>
                  <div className="space-y-2"><Label>Activity type</Label><Select value={activityForm.activityType} onValueChange={(value) => setActivityForm({ ...activityForm, activityType: value })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["call", "meeting", "email", "whatsapp", "site_visit", "follow_up", "quote_sent"].map((item) => <SelectItem key={item} value={item}>{item.replace("_", " ")}</SelectItem>)}</SelectContent></Select></div>
                  <div className="space-y-2"><Label>Related deal (optional)</Label><Select value={activityForm.dealId || "none"} onValueChange={(value) => {
                    const selected = openDeals.find((deal) => deal.id === Number(value));
                    setActivityForm({ ...activityForm, dealId: value === "none" ? "" : value, ...(selected ? { organizationId: selected.organizationId ? String(selected.organizationId) : "" } : {}) });
                  }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No deal</SelectItem>{openDeals.map((deal) => <SelectItem key={deal.id} value={String(deal.id)}>{deal.title}</SelectItem>)}</SelectContent></Select></div>
                  {!salesperson && <div className="space-y-2"><Label>Salesperson</Label><Select value={activityForm.salespersonAgentId} onValueChange={(value) => setActivityForm({ ...activityForm, salespersonAgentId: value })}><SelectTrigger><SelectValue placeholder="Choose salesperson" /></SelectTrigger><SelectContent>{options?.agents.map((agent) => <SelectItem key={agent.id} value={String(agent.id)}>{agent.name}</SelectItem>)}</SelectContent></Select></div>}
                  <div className="space-y-2"><Label>Summary</Label><Textarea required value={activityForm.subject} onChange={(event) => setActivityForm({ ...activityForm, subject: event.target.value })} rows={2} /></div>
                  <div className="space-y-2"><Label>Next step</Label><Input value={activityForm.nextStep} onChange={(event) => setActivityForm({ ...activityForm, nextStep: event.target.value })} /></div>
                  <div className="space-y-2"><Label>Due date (SAST)</Label><Input type="datetime-local" value={activityForm.nextStepDueAt} onChange={(event) => setActivityForm({ ...activityForm, nextStepDueAt: event.target.value })} /></div>
                  <Button className="w-full" type="submit" disabled={mutation.isPending || !activityFormValid}>Save activity</Button>
                </form>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>My Open Deals</CardTitle></CardHeader>
              <CardContent className="space-y-3">{openDeals.map((deal) => <DealSummary key={deal.id} deal={deal} />)}{!openDeals.length && <Empty>No open deals assigned.</Empty>}</CardContent>
            </Card>
          </div>
        )}

        {section === "rules" && (
          <Card>
            <CardHeader><CardTitle>How SalesDesk Access and Records Work</CardTitle><p className="text-sm text-muted-foreground">Rules enforced by the API; this page is an at-a-glance reference.</p></CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <Rule title="Account access">Salesperson Agents see only Leads, Deals, activities, and goals owned by their Agent profile; creating a record does not grant visibility to records owned by someone else. Admins and Supervisors can view CRM data across all salespeople. An Admin's own sales records remain private from salesperson Agents when owned by the Admin's Agent profile.</Rule>
              <Rule title="Deal ownership">Salesperson ownership is resolved from the signed-in account. Admins and Supervisors can assign a deal to an active salesperson; creator and owner are stored separately.</Rule>
              <Rule title="Stage history">Forward stage changes need no note. Moving backward needs a correction note. Won/Lost deals can only be reopened to an active stage by an Admin or Supervisor with a reason.</Rule>
              <Rule title="Assignment history">Reassignment is separate from stage history and requires a reason. Archived-owner deals are read-only until reassigned.</Rule>
              <Rule title="Invoice and stock">The Invoice pipeline stage means a quote is awaiting a decision; it is not a formal invoice, does not mean Won, and does not deduct stock. The business stock-deduction trigger is issuing the formal customer invoice. SalesDesk currently records stock requirements only; posting an invoice stock deduction is not implemented yet.</Rule>
              <Rule title="Goals and periods">Only Admins create goals. Activity, deal-created, deal-won and won-value targets are separate. Period boundaries are calculated in South Africa time.</Rule>
              <Rule title="Archive and deletion">CRM history is retained. Deals are archived rather than deleted, and archived records are excluded from normal pipeline results.</Rule>
            </CardContent>
          </Card>
        )}
      </div>
      <Dialog open={Boolean(reassigningDeal)} onOpenChange={(open) => { if (!open) setReassigningDeal(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reassign Deal Owner</DialogTitle>
            <DialogDescription>Assignment history is recorded separately from stage history.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={saveReassignment}>
            <div className="space-y-2"><Label>New owner</Label><Select value={reassignForm.ownerAgentId} onValueChange={(value) => setReassignForm({ ...reassignForm, ownerAgentId: value })}><SelectTrigger><SelectValue placeholder="Choose active salesperson" /></SelectTrigger><SelectContent>{options?.agents.map((agent) => <SelectItem key={agent.id} value={String(agent.id)}>{agent.name}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2"><Label>Reason</Label><Textarea required value={reassignForm.reason} onChange={(event) => setReassignForm({ ...reassignForm, reason: event.target.value })} rows={3} /></div>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setReassigningDeal(null)}>Cancel</Button><Button type="submit" disabled={mutation.isPending || !reassignForm.ownerAgentId || !reassignForm.reason.trim()}>Reassign deal</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(historyDeal)} onOpenChange={(open) => { if (!open) setHistoryDeal(null); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>History · {historyDeal?.title}</DialogTitle><DialogDescription>Stage transitions and ownership changes are kept as separate audit trails.</DialogDescription></DialogHeader>
          {historyQuery.isLoading ? <p className="py-4 text-sm text-muted-foreground">Loading history…</p> : historyQuery.error ? <p role="alert" className="text-sm text-destructive">{historyQuery.error instanceof Error ? historyQuery.error.message : "Could not load history."}</p> : (
            <div className="grid gap-6 md:grid-cols-2">
              <div><h3 className="mb-3 font-semibold">Stage History</h3><div className="space-y-3">{historyQuery.data?.stageHistory.map((entry) => <div key={entry.id} className="border-l-2 border-primary/30 pl-3 text-sm"><p className="font-medium">{entry.fromStageName ?? (entry.fromStage ? stageLabel(entry.fromStage) : "—")} → {entry.toStageName ?? stageLabel(entry.toStage)}</p><p className="text-muted-foreground">{dateLabel(entry.changedAt)} · {entry.changedByUserId ?? "System"}</p>{entry.note && <p className="mt-1">{entry.note}</p>}</div>)}{!historyQuery.data?.stageHistory.length && <Empty>No stage changes.</Empty>}</div></div>
              <div><h3 className="mb-3 font-semibold">Assignment History</h3><div className="space-y-3">{historyQuery.data?.assignmentHistory.map((entry) => <div key={entry.id} className="border-l-2 border-amber-400 pl-3 text-sm"><p className="font-medium">{entry.fromAgentId ?? "Unassigned"} → {options?.agents.find((agent) => agent.id === entry.toAgentId)?.name ?? `Agent ${entry.toAgentId}`}</p><p className="text-muted-foreground">{dateLabel(entry.changedAt)} · {entry.changedByUserId ?? "System"}</p>{entry.reason && <p className="mt-1">{entry.reason}</p>}</div>)}{!historyQuery.data?.assignmentHistory.length && <Empty>No assignment changes.</Empty>}</div></div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(detailsDeal)} onOpenChange={(open) => { if (!open) setDetailsDeal(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{dealDetailQuery.data?.data.title ?? detailsDeal?.title}</DialogTitle>
            <DialogDescription>{dealCompanyName(dealDetailQuery.data?.data ?? detailsDeal)} · {dealDetailQuery.data?.data.pipeline?.name ?? detailsDeal?.pipeline?.name ?? "Pipeline"}</DialogDescription>
          </DialogHeader>
          {dealDetailQuery.isLoading ? <p className="py-4 text-sm text-muted-foreground">Loading deal details…</p> : dealDetailQuery.error ? <p role="alert" className="text-sm text-destructive">{dealDetailQuery.error instanceof Error ? dealDetailQuery.error.message : "Could not load deal details."}</p> : dealDetailQuery.data?.data && (
            <div className="space-y-6">
              <div className="grid gap-3 sm:grid-cols-4">
                <Metric title="Deal value" value={money(dealDetailQuery.data.data.value)} />
                <Metric title="Stage" value={`${dealDetailQuery.data.data.stageName} · ${dealDetailQuery.data.data.stageProbability}%`} />
                <Metric title="Vehicles" value={dealDetailQuery.data.data.vehicleCount} />
                <Metric title="Expected close" value={dateLabel(dealDetailQuery.data.data.expectedCloseDate)} />
              </div>
              <p className="text-sm text-muted-foreground">Owner: <span className="font-medium text-foreground">{dealDetailQuery.data.data.owner?.name ?? "Unassigned"}</span> · Created by: <span className="font-medium text-foreground">{dealDetailQuery.data.data.createdBy?.name ?? "Unknown user"}</span></p>
              {dealDetailQuery.data.data.stageKind === "active" && dealDetailQuery.data.data.stageName.trim().toLowerCase() === "invoice" && (
                <div role="status" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3">
                  <Badge variant="outline">Invoice - Awaiting decision, NOT Won</Badge>
                  <p className="mt-2 text-sm">This deal remains open. A customer is created only after the Won action.</p>
                </div>
              )}
              {dealDetailQuery.data.data.stageKind === "active" && (
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="destructive" onClick={() => { const deal = dealDetailQuery.data?.data; if (deal) markDealOutcome(deal, "lost"); }}>Mark Lost</Button>
                  <Button type="button" onClick={() => { const deal = dealDetailQuery.data?.data; if (deal) markDealOutcome(deal, "won"); }}>{dealDetailQuery.data.data.customerLeadCompanyId ? "Mark Won - Create Customer" : "Mark Won"}</Button>
                </div>
              )}
              <p className="text-sm text-muted-foreground">Label: {dealDetailQuery.data.data.label}</p>
              <section className="space-y-2">
                <h3 className="font-semibold">Stock Requirements</h3>
                {dealDetailQuery.data.data.stockAllocations.length
                  ? <ul className="space-y-1 text-sm">{dealDetailQuery.data.data.stockAllocations.map((allocation) => <li key={`${allocation.stockSource ?? "legacy"}-${allocation.stockItemId}`}>{allocation.name}{allocation.sku ? ` (${allocation.sku})` : ""}: {allocation.quantity} {allocation.unit}</li>)}</ul>
                  : <p className="text-sm text-muted-foreground">No stock items recorded for this deal.</p>}
                <p className="text-xs text-muted-foreground">These are deal requirements only; on-hand stock is unchanged.</p>
                <p className="text-xs text-muted-foreground">Inventory is intended to deduct when the formal customer invoice is issued, not when a deal enters the Invoice pipeline stage. Invoice stock posting is not yet implemented in SalesDesk.</p>
              </section>
              <div className="space-y-2">
                <div className="flex justify-between text-xs text-muted-foreground"><span>Pipeline progress</span><span>{dealDetailQuery.data.data.stagePosition + 1} of {pipelines.find((pipeline) => pipeline.id === dealDetailQuery.data?.data.pipelineId)?.stages.filter((stage) => stage.stageKind === "active").length ?? 1} active stages</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${Math.min(100, dealDetailQuery.data.data.stageProbability)}%` }} /></div>
              </div>
              {user?.role === "admin" && <div><Button variant="outline" size="sm" onClick={addCustomField}>Add custom field</Button></div>}
              <form className="space-y-4 rounded-md border p-4" onSubmit={saveDealDetails}>
                <h3 className="font-semibold">Custom Fields</h3>
                {dealDetailQuery.data.data.fields.map((field) => (
                  <div key={field.id} className="space-y-2">
                    <Label>{field.name}{field.isRequired ? " *" : ""}</Label>
                    {field.fieldType === "single_select" ? (
                      <Select value={String(detailValues[field.fieldKey] ?? "")} onValueChange={(value) => setDetailValues((current) => ({ ...current, [field.fieldKey]: value }))}>
                        <SelectTrigger><SelectValue placeholder="Choose" /></SelectTrigger><SelectContent>{field.options.map((option) => <SelectItem key={option} value={option}>{option}</SelectItem>)}</SelectContent>
                      </Select>
                    ) : field.fieldType === "multi_select" ? (
                      <Input value={Array.isArray(detailValues[field.fieldKey]) ? (detailValues[field.fieldKey] as string[]).join(", ") : ""} placeholder="Separate options with commas" onChange={(event) => setDetailValues((current) => ({ ...current, [field.fieldKey]: event.target.value.split(",").map((value) => value.trim()).filter(Boolean) }))} />
                    ) : (
                      <Input
                        type={field.fieldType === "number" ? "number" : field.fieldType === "date" ? "date" : "text"}
                        value={String(detailValues[field.fieldKey] ?? "")}
                        onChange={(event) => setDetailValues((current) => ({
                          ...current,
                          [field.fieldKey]: field.fieldType === "number"
                            ? event.target.value === "" ? null : Number(event.target.value)
                            : event.target.value,
                        }))}
                      />
                    )}
                  </div>
                ))}
                {!dealDetailQuery.data.data.fields.length && <p className="text-sm text-muted-foreground">No custom fields have been configured.</p>}
                <Button type="submit" disabled={mutation.isPending}>Save custom fields</Button>
              </form>
              <section className="space-y-3">
                <h3 className="font-semibold">Timeline</h3>
                {dealDetailQuery.data.data.timeline.map((item) => (
                  <div key={item.id} className="border-l-2 border-primary/30 pl-3 text-sm">
                    <div className="flex flex-wrap justify-between gap-2"><p className="font-medium">{item.subject || item.activityType?.replace("_", " ") || item.type}</p><p className="text-xs text-muted-foreground">{dateLabel(item.occurredAt)}</p></div>
                    {item.notes && <p className="mt-1 text-muted-foreground">{item.notes}</p>}
                  </div>
                ))}
                {!dealDetailQuery.data.data.timeline.length && <Empty>No timeline events recorded.</Empty>}
              </section>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={leadFormOpen} onOpenChange={setLeadFormOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Add Lead</DialogTitle>
            <DialogDescription>A Lead is a prospect only. No customer organisation is created until a linked deal is marked Won.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={createLead}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2"><Label>Company / Customer Lead company *</Label><Input required value={leadForm.company} onChange={(event) => setLeadForm({ ...leadForm, company: event.target.value })} /></div>
              <div className="space-y-2"><Label>Contact person *</Label><Input required value={leadForm.name} onChange={(event) => setLeadForm({ ...leadForm, name: event.target.value })} /></div>
              <div className="space-y-2"><Label>Cellphone</Label><Input type="tel" value={leadForm.cellphone} onChange={(event) => setLeadForm({ ...leadForm, cellphone: event.target.value })} /></div>
              <div className="space-y-2"><Label>Landline</Label><Input type="tel" value={leadForm.landline} onChange={(event) => setLeadForm({ ...leadForm, landline: event.target.value })} /></div>
              <div className="space-y-2"><Label>Email</Label><Input type="email" value={leadForm.email} onChange={(event) => setLeadForm({ ...leadForm, email: event.target.value })} /></div>
              <div className="space-y-2"><Label>Source</Label><Input value={leadForm.source} onChange={(event) => setLeadForm({ ...leadForm, source: event.target.value })} /></div>
              <div className="space-y-2"><Label>Vehicle count estimate</Label><Input type="number" min="0" step="1" value={leadForm.vehicleCountEstimate} onChange={(event) => setLeadForm({ ...leadForm, vehicleCountEstimate: event.target.value })} /></div>
              {!salesperson && <div className="space-y-2"><Label>Owner *</Label><Select value={leadForm.ownerAgentId} onValueChange={(value) => setLeadForm({ ...leadForm, ownerAgentId: value })}><SelectTrigger><SelectValue placeholder="Choose active salesperson" /></SelectTrigger><SelectContent>{options?.agents.map((agent) => <SelectItem key={agent.id} value={String(agent.id)}>{agent.name}</SelectItem>)}</SelectContent></Select></div>}
            </div>
            <div className="space-y-2"><Label>Notes</Label><Textarea rows={4} value={leadForm.notes} onChange={(event) => setLeadForm({ ...leadForm, notes: event.target.value })} /></div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setLeadFormOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={mutation.isPending || !leadForm.company.trim() || !leadForm.name.trim() || (!salesperson && !leadForm.ownerAgentId)}><Plus className="mr-2 h-4 w-4" /> Save lead</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(selectedLead)} onOpenChange={(open) => {
        if (!open) {
          setSelectedLead(null);
          setLeadEditMode(false);
        }
      }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{leadEditMode ? "Edit lead details" : selectedLead?.name}</DialogTitle>
            <DialogDescription>
              {leadEditMode
                ? "Update the contact and company details captured for this lead."
                : `${selectedLead?.organization?.name || selectedLead?.customerLeadCompany?.name || selectedLead?.company || "Prospect"} · Owner: ${selectedLead?.owner?.name ?? "Unknown"}`}
            </DialogDescription>
          </DialogHeader>
          {selectedLead && leadEditMode && (
            <form className="space-y-4" onSubmit={saveLeadDetails}>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2"><Label>Company / Customer Lead company *</Label><Input required value={leadEditForm.company} onChange={(event) => setLeadEditForm({ ...leadEditForm, company: event.target.value })} /></div>
                <div className="space-y-2"><Label>Contact person *</Label><Input required value={leadEditForm.name} onChange={(event) => setLeadEditForm({ ...leadEditForm, name: event.target.value })} /></div>
                <div className="space-y-2"><Label>Cellphone</Label><Input type="tel" value={leadEditForm.cellphone} onChange={(event) => setLeadEditForm({ ...leadEditForm, cellphone: event.target.value })} /></div>
                <div className="space-y-2"><Label>Landline</Label><Input type="tel" value={leadEditForm.landline} onChange={(event) => setLeadEditForm({ ...leadEditForm, landline: event.target.value })} /></div>
                <div className="space-y-2"><Label>Email</Label><Input type="email" value={leadEditForm.email} onChange={(event) => setLeadEditForm({ ...leadEditForm, email: event.target.value })} /></div>
                <div className="space-y-2"><Label>Source</Label><Input value={leadEditForm.source} onChange={(event) => setLeadEditForm({ ...leadEditForm, source: event.target.value })} /></div>
                <div className="space-y-2"><Label>Vehicle count estimate</Label><Input type="number" min="0" step="1" value={leadEditForm.vehicleCountEstimate} onChange={(event) => setLeadEditForm({ ...leadEditForm, vehicleCountEstimate: event.target.value })} /></div>
              </div>
              <div className="space-y-2"><Label>Notes</Label><Textarea rows={4} value={leadEditForm.notes} onChange={(event) => setLeadEditForm({ ...leadEditForm, notes: event.target.value })} /></div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setLeadEditMode(false)}>Cancel</Button>
                <Button type="submit" disabled={updateLeadMutation.isPending || !leadEditForm.company.trim() || !leadEditForm.name.trim()}>
                  {updateLeadMutation.isPending ? "Saving…" : "Save changes"}
                </Button>
              </DialogFooter>
            </form>
          )}
          {selectedLead && !leadEditMode && (
            <div className="space-y-5">
              {selectedLead.status !== "converted" && (
                <div className="flex justify-end">
                  <Button type="button" variant="outline" onClick={() => startEditingLead(selectedLead)}>Edit initial details</Button>
                </div>
              )}
              <div className="grid gap-2 text-sm sm:grid-cols-2">
                <p>Email: {selectedLead.email || "Not set"}</p>
                <p>Cellphone: {selectedLead.cellphone || selectedLead.phone || "Not set"}</p>
                <p>Landline: {selectedLead.landline || "Not set"}</p>
                <p>Source: {selectedLead.source || "Not set"}</p>
                <p>Status: {selectedLead.status === "converted" ? "Converted · Customer created" : selectedLead.status}</p>
                <p>Vehicle estimate: {selectedLead.vehicleCountEstimate ?? "Not set"}</p>
              </div>
              {selectedLead.notes && <p className="whitespace-pre-wrap rounded-md border p-3 text-sm">{selectedLead.notes}</p>}
              <section className="space-y-3"><h3 className="font-semibold">Lead Activity History</h3>{leadActivitiesQuery.data?.data.map((activity) => <div key={activity.id} className="border-l-2 border-primary/30 pl-3 text-sm"><p className="font-medium">{activity.subject || activity.activityType.replace("_", " ")}</p><p className="text-xs text-muted-foreground">{dateLabel(activity.occurredAt)}</p>{activity.notes && <p className="mt-1">{activity.notes}</p>}</div>)}{!leadActivitiesQuery.data?.data.length && <Empty>No lead interactions yet.</Empty>}</section>
              {selectedLead.status !== "converted" && selectedLead.status !== "disqualified" && (
                <form className="space-y-3 rounded-md border p-4" onSubmit={logLeadActivity}>
                  <h3 className="font-semibold">Log an Interaction</h3>
                  <Select value={leadActivityForm.activityType} onValueChange={(value) => setLeadActivityForm({ ...leadActivityForm, activityType: value })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["call", "meeting", "email", "whatsapp", "site_visit", "follow_up", "quote_sent"].map((item) => <SelectItem key={item} value={item}>{item.replace("_", " ")}</SelectItem>)}</SelectContent></Select>
                  <Input placeholder="Subject" value={leadActivityForm.subject} onChange={(event) => setLeadActivityForm({ ...leadActivityForm, subject: event.target.value })} />
                  <Textarea placeholder="Notes" value={leadActivityForm.notes} onChange={(event) => setLeadActivityForm({ ...leadActivityForm, notes: event.target.value })} />
                  <Button type="submit" disabled={mutation.isPending}>Save interaction</Button>
                </form>
              )}
              {selectedLead.convertedDealId && <p className="text-sm">Customer created. Lead history is linked to deal #{selectedLead.convertedDealId}.</p>}
              {selectedLead.status !== "converted" && selectedLead.status !== "disqualified" && (
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">Creating a deal does not convert this lead or create a customer. The customer is created only when the deal is marked Won.</p>
                  <Button type="button" onClick={() => createDealFromLead(selectedLead)}>Create deal</Button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>Import Deals</DialogTitle><DialogDescription>Import rows must use existing organisation names. Validate first; no records are written until you confirm.</DialogDescription></DialogHeader>
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={downloadImportTemplate}>Download template</Button><Input type="file" accept=".xlsx,.xls,.csv" onChange={(event) => void readImportFile(event.target.files?.[0])} /></div>
            {importRows.length > 0 && <p className="text-sm">{importRows.length} rows loaded for {selectedPipeline?.name ?? "the default pipeline"}.</p>}
            <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={!importRows.length} onClick={() => void validateImport()}>Validate import</Button><Button type="button" disabled={!importValidation?.valid || mutation.isPending} onClick={() => void runImport()}>Import {importRows.length} deals</Button></div>
            {importValidation && <div className={`rounded-md border p-3 text-sm ${importValidation.valid ? "border-green-500/40 bg-green-500/5" : "border-destructive/40 bg-destructive/5"}`}><p>{importValidation.valid ? `${importValidation.rowsChecked} rows passed validation.` : `${importValidation.errors.length} rows need attention.`}</p>{importValidation.errors.map((item) => <p key={item.row} className="mt-2">Row {item.row}: {item.errors.join(" ")}</p>)}</div>}
          </div>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}

function Metric({ title, value, danger = false, detail }: { title: string; value: string | number; danger?: boolean; detail?: string }) {
  return <Card><CardContent className="pt-6"><p className="text-sm text-muted-foreground">{title}</p><p className={`mt-2 text-2xl font-bold ${danger ? "text-destructive" : ""}`}>{value}</p>{detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}</CardContent></Card>;
}

function StockAllocationFields({
  items,
  rows,
  onChange,
}: {
  items: CrmStockItem[];
  rows: StockAllocationDraft[];
  onChange: (rows: StockAllocationDraft[]) => void;
}) {
  const selectedIds = rows.map((row) => row.stockItemId).filter(Boolean);
  const hasAvailableItem = items.some((item) => !selectedIds.includes(String(item.id)));
  return (
    <div className="space-y-2">
      <Label>Product / CRM stock item requirements *</Label>
      {rows.map((row, index) => {
        const availableItems = items.filter((item) =>
          row.stockItemId === String(item.id) || !selectedIds.includes(String(item.id)),
        );
        return (
          <div key={index} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_120px_auto]">
            <Select value={row.stockItemId} onValueChange={(stockItemId) => onChange(rows.map((item, rowIndex) => rowIndex === index ? { ...item, stockItemId } : item))}>
              <SelectTrigger><SelectValue placeholder="Choose stock item" /></SelectTrigger>
              <SelectContent className="max-h-72 overflow-y-auto">{availableItems.map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name} · {item.code} · {item.category} · {item.itemType} · {item.itemType === "physical" ? `on hand: ${item.quantityOnHand} · ` : ""}{priceExclVat(item)}</SelectItem>)}</SelectContent>
            </Select>
            <Input type="number" min="1" step="1" required aria-label="Allocated quantity" placeholder="Quantity" value={row.quantity} onChange={(event) => onChange(rows.map((item, rowIndex) => rowIndex === index ? { ...item, quantity: event.target.value } : item))} />
            <Button type="button" variant="outline" onClick={() => onChange(rows.filter((_, rowIndex) => rowIndex !== index))}>Remove</Button>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="sm" disabled={!hasAvailableItem} onClick={() => onChange([...rows, { stockItemId: "", quantity: "" }])}>Add stock item</Button>
        <span className="text-xs text-muted-foreground">Select products and installation services from the CRM catalog. Quantities are requirements only; on-hand inventory is not deducted.</span>
      </div>
    </div>
  );
}

function DealSummary({ deal }: { deal: Deal }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b pb-3 last:border-0 last:pb-0">
      <div className="min-w-0"><p className="truncate font-medium">{deal.title}</p><p className="truncate text-sm text-muted-foreground">{deal.organization?.name ?? deal.customerLeadCompany?.name ?? "Customer Lead"}{deal.organization?.isArchived ? " (archived)" : ""} · {deal.vehicleCount} vehicles · {deal.owner?.name ?? "Unknown owner"}</p>{deal.stockAllocations.length > 0 && <p className="truncate text-xs text-muted-foreground">{deal.stockAllocations.map((allocation) => `${allocation.name} × ${allocation.quantity}`).join(", ")}</p>}</div>
      <div className="shrink-0 text-right"><p className="font-semibold">{money(deal.value)}</p><Badge variant="outline">{deal.stageName || stageLabel(deal.stage)}</Badge></div>
    </div>
  );
}

function ProgressLine({ label, current, target, currency = false }: { label: string; current: number; target: number; currency?: boolean }) {
  const percent = target > 0 ? Math.min(100, Math.round(current / target * 100)) : 0;
  return (
    <div>
      <div className="mb-1 flex justify-between gap-2"><span>{label}</span><span className="font-medium">{currency ? money(current) : current} / {currency ? money(target) : target}</span></div>
      <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} /></div>
    </div>
  );
}

function TargetInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <div className="space-y-2"><Label>{label}</Label><Input type="number" min="0" step="1" value={value} onChange={(event) => onChange(event.target.value)} /></div>;
}

function Rule({ title, children }: { title: string; children: string }) {
  return <div className="rounded-lg border p-4"><h3 className="font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">{children}</p></div>;
}

function Empty({ children }: { children: string }) {
  return <p className="py-4 text-center text-sm text-muted-foreground">{children}</p>;
}
