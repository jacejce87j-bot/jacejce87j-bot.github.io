import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { AppLayout } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { getApiUrl, getAuthHeaders } from "@/lib/api";
import { useSupportUser } from "@/hooks/use-support-user";
import { getSchedulingPrefill } from "@/lib/service-workflow-scheduling";
import {
  getListContactsQueryKey,
  getListOrganizationsQueryKey,
  useListContacts,
  useListOrganizations,
  useListTicketTemplates,
  type TicketTemplate,
  type TicketTemplateField,
} from "@workspace/api-client-react";
import { useUpload } from "@workspace/object-storage-web";
import { formatDateTime, formatRelativeTime, getInitials } from "@/lib/utils";
import { ArrowUpDown, CalendarClock, ClipboardList, Loader2, Plus, RefreshCw, Search, Wrench } from "lucide-react";

type Stage =
  | "intake"
  | "triage"
  | "awaiting_scheduling"
  | "scheduled"
  | "in_hardware"
  | "hardware_complete"
  | "software_verification"
  | "software_verification_pending"
  | "client_signoff"
  | "accounts"
  | "closed";
type Technician = { id: number; name: string; userId: string | null };
type StockLine = { id: number; stockItemId: number; name: string; unit: string; quantity: number; deductedAt: string | null };
type JobPhoto = {
  name: string;
  size: number;
  contentType: string;
  objectPath: string;
  uploadedAt: string;
};
type TicketTemplateValue = { key: string; label: string; value: string };
type HistoryEvent = {
  id: number;
  eventType: string;
  fromStatus?: string | null;
  toStatus?: string | null;
  fromStage?: string | null;
  toStage?: string | null;
  description: string;
  createdAt: string;
};
type JobCard = {
  id: number;
  ticketId: number;
  cardNumber: number;
  status: string;
  createdAt?: string;
  updatedAt?: string;
  fieldAgentId: number | null;
  scheduledAt: string | null;
  fleetNum: string | null;
  reg: string | null;
  deviceId: string;
  deviceType: string;
  deviceCell: string;
  trackingImei: string | null;
  trackingType: string | null;
  trackingCellNum: string | null;
  make: string;
  model: string;
  colour: string;
  vesa: string | null;
  hours: string | null;
  installNotes: string | null;
  photos: JobPhoto[];
  failureReason: string | null;
  reworkReason: string | null;
  ticket?: {
    id: number;
    subject: string;
    description?: string | null;
    requesterId?: number | null;
    organizationName?: string | null;
    contactName?: string | null;
    contactEmail?: string | null;
    contactPhone?: string | null;
    siteName?: string | null;
    siteAddress?: string | null;
    ticketTemplateId?: number | null;
    templateData?: TicketTemplateValue[];
  };
  fieldAgent?: { id: number; name: string } | null;
  inventory?: Array<{ stockItemId: number; name: string; unit: string; quantityOnHand: number }>;
  usages?: StockLine[];
  signatures?: Array<{ id: number; objectPath: string; signedAt: string }>;
  events?: HistoryEvent[];
};
type JobCardEditForm = {
  fieldAgentId: string;
  scheduledAt: string;
  fleetNum: string;
  reg: string;
  deviceId: string;
  deviceType: string;
  deviceCell: string;
  trackingImei: string;
  trackingType: string;
  trackingCellNum: string;
  make: string;
  model: string;
  colour: string;
  vesa: string;
  hours: string;
  installNotes: string;
  failureReason: string;
  reworkReason: string;
};
type ServiceRow = {
  ticketId: number;
  source: string;
  subject: string;
  organizationName: string | null;
  contactName: string | null;
  priority: string;
  serviceType: string;
  workType: "remote" | "software_only" | "field_visit" | null;
  stage: Stage;
  softwareStatus: string;
  softwarePreparationStatus: string;
  accountsStatus: string | null;
  createdAt: string;
  updatedAt: string;
  lastJobCard: {
    id: number;
    cardNumber: number;
    status: string;
    scheduledAt: string | null;
    fieldAgentId: number | null;
    fieldAgentName: string | null;
  } | null;
};
type TicketDetail = {
  ticket: {
    id: number;
    siteId: number | null;
    subject: string;
    description: string | null;
    priority: string;
    channel: string;
    fleetNum: string | null;
    reg: string | null;
    deviceId: string | null;
    deviceType: string | null;
    deviceCellNo: string | null;
    trackingImei: string | null;
    trackingType: string | null;
    trackingCellNum: string | null;
    vin: string | null;
    engine: string | null;
    odo: string | null;
    make: string | null;
    model: string | null;
    colour: string | null;
    siteName: string | null;
    siteAddress: string | null;
    scheduledAt: string | null;
    vesaNum: string | null;
  };
  workflow: {
    source: string;
    serviceType: string;
    workType: "remote" | "software_only" | "field_visit" | null;
    workScope: string | null;
    conversionReason: string | null;
    stage: Stage;
    softwareStatus: string;
    softwarePreparationStatus: string;
    softwarePreparationNotes: string | null;
    softwareVerificationRequired: boolean;
    softwareVerificationReason: string | null;
    softwareExceptionReason: string | null;
    softwareExceptionOwnerUserId: string | null;
    softwareExceptionDueAt: string | null;
    softwareRiskAcceptanceReason: string | null;
    accountsStatus: string | null;
    accountsReason: string | null;
    accountsChecklist: Record<string, "done" | "not_applicable">;
    softwarePlatform: string | null;
    softwareUpdatedAt: string | null;
    unitUpdating: boolean | null;
    softwareNotes: string | null;
    softwareVin: string | null;
    softwareEngineNo: string | null;
    softwareOdo: string | null;
    softwareCameraChannels: string | null;
    resolutionNote: string | null;
  };
  organization: { name: string; address: string | null } | null;
  contact: { name: string; email: string | null; phone: string | null } | null;
  jobCards: JobCard[];
  events: HistoryEvent[];
};

const serviceTypeOptions = [
  ["new_install", "New Install"],
  ["repair", "Repair"],
  ["removal", "Removal"],
  ["additional_unit", "Additional Unit"],
  ["maintenance", "Maintenance"],
  ["other", "Other"],
];
const requiredTemplateFieldAliases = [
  ["reg", "registration", "regno", "regnumber", "registrationno", "registrationnumber", "vehicleregistration", "numberplate"],
  ["vin", "vinnumber", "chassis", "chassisnumber"],
  ["engine", "engineno", "enginenumber"],
  ["cameraid", "deviceid"],
  ["cameracell", "cameracellno", "cameracellnumber", "devicecell", "devicecellno"],
  ["trackingid", "trackingimei", "trackingdeviceid", "trackingserialnumber"],
  ["trackingcell", "trackingcellno", "trackingcellnumber", "trackingcellnum"],
];

function isRequiredTemplateField(field: TicketTemplateField) {
  const names = [field.key, field.label]
    .map((name) => name.toLowerCase().replace(/[^a-z0-9]/g, ""));
  return field.required === true || requiredTemplateFieldAliases.some((aliases) =>
    names.some((name) => aliases.includes(name))
  );
}

const stageLabels: Record<Stage, string> = {
  intake: "Intake",
  triage: "Triage",
  awaiting_scheduling: "Awaiting Scheduling",
  scheduled: "Scheduled",
  in_hardware: "In Hardware",
  hardware_complete: "Hardware Complete",
  software_verification: "Software Verification",
  software_verification_pending: "Software Verification Pending",
  client_signoff: "Client Sign-Off",
  accounts: "Accounts",
  closed: "Closed",
};

const stageOptions = Object.entries(stageLabels) as Array<[Stage, string]>;

function serviceStatusClass(status: string) {
  switch (status) {
    case "closed":
    case "client_signed_off":
      return "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200";
    case "scheduled":
    case "in_hardware":
      return "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200";
    case "pending":
    case "awaiting_scheduling":
    case "software_verification_pending":
    case "follow_up_required":
      return "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200";
    case "failed":
    case "visit_failed":
      return "border-destructive/30 bg-destructive/10 text-destructive";
    default:
      return "border-border bg-muted text-muted-foreground";
  }
}

function queueRelativeTime(value: string) {
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime()) ? "—" : formatRelativeTime(value);
}

function localDateTimeValue(value?: string | null) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function normalizeTemplateFieldKey(value: string) {
  const normalized = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const aliases: Record<string, string> = {
    fleetnum: "fleetNum",
    "fleet num": "fleetNum",
    "fleet no": "fleetNum",
    fleetnumber: "fleetNum",
    "fleet number": "fleetNum",
    "reg no": "reg",
    regno: "reg",
    "number plate": "reg",
    numberplate: "reg",
    registration: "reg",
    "vehicle registration": "reg",
    "vehicle make": "make",
    "vehicle model": "model",
    "vehicle colour": "colour",
    "vehicle color": "colour",
    color: "colour",
    "device id": "deviceId",
    deviceid: "deviceId",
    cameraid: "deviceId",
    devicetype: "deviceType",
    "camera type": "deviceType",
    "device type": "deviceType",
    devicecell: "deviceCell",
    devicecellno: "deviceCell",
    "device cell": "deviceCell",
    "device cell no": "deviceCell",
    cameracellno: "deviceCell",
    "camera cell no": "deviceCell",
    "camera cell number": "deviceCell",
    "tracker imei": "trackingImei",
    trackingimei: "trackingImei",
    "tracking imei": "trackingImei",
    "tracker type": "trackingType",
    trackingtype: "trackingType",
    "tracking type": "trackingType",
    trackingcellnum: "trackingCellNum",
    "tracking cell num": "trackingCellNum",
    "tracking cell number": "trackingCellNum",
    "tracker cell": "trackingCellNum",
    vesa: "vesa",
    vesanum: "vesa",
    hrs: "hours",
    hours: "hours",
    "installation hours": "hours",
    "channel 1": "channel",
    "channel 2": "channel",
    "channel 3": "channel",
    "channel 4": "channel",
    "channel 5": "channel",
    "channel 6": "channel",
    "channel 7": "channel",
    "channel 8": "channel",
  };
  return aliases[normalized] ?? normalized.replace(/\s+/g, "");
}

type JobCardTemplateFieldKey =
  | "fleetNum"
  | "reg"
  | "deviceId"
  | "deviceType"
  | "deviceCell"
  | "trackingImei"
  | "trackingType"
  | "trackingCellNum"
  | "make"
  | "model"
  | "colour"
  | "vesa"
  | "hours";
type ResolvedTicketTemplateField = TicketTemplateField & { templateKey: string };

function jobCardFieldForTemplateField(key: string): JobCardTemplateFieldKey | undefined {
  const fields: Record<string, JobCardTemplateFieldKey> = {
    fleetNum: "fleetNum",
    reg: "reg",
    deviceId: "deviceId",
    deviceType: "deviceType",
    deviceCell: "deviceCell",
    trackingImei: "trackingImei",
    trackingType: "trackingType",
    trackingCellNum: "trackingCellNum",
    make: "make",
    model: "model",
    colour: "colour",
    vesa: "vesa",
    hours: "hours",
  };
  return fields[key];
}

function getTemplateFields(template: TicketTemplate): ResolvedTicketTemplateField[] {
  const sourceFields = template.fields?.length
    ? template.fields
    : template.description.split(/\r?\n/).flatMap((line) => {
      const match = line.trim().match(/^([^:]+):\s*(.*)$/);
      return match
        ? [{ key: match[1].trim(), label: match[1].trim(), value: match[2].trim() }]
        : [];
    });
  return sourceFields
    .map((field) => ({
      ...field,
      templateKey: field.key,
      key: normalizeTemplateFieldKey(field.key || field.label),
      label: field.label || field.key,
    }))
    .filter((field, index, fields) =>
      field.key && fields.findIndex((candidate) => candidate.key === field.key) === index
    );
}

function resolveJobCardTemplate(
  ticket: JobCard["ticket"] | undefined,
  templates: TicketTemplate[],
) {
  if (!ticket) return undefined;
  if (ticket.ticketTemplateId != null) {
    const linkedTemplate = templates.find((template) => template.id === ticket.ticketTemplateId);
    if (linkedTemplate) return linkedTemplate;
  }

  const savedKeys = new Set((ticket.templateData ?? []).flatMap((field) => [
    normalizeTemplateFieldKey(field.key),
    normalizeTemplateFieldKey(field.label),
  ]));
  const candidates = templates.map((template) => {
    const fields = getTemplateFields(template);
    const matchingFields = fields.filter((field) =>
      savedKeys.has(normalizeTemplateFieldKey(field.key))
      || savedKeys.has(normalizeTemplateFieldKey(field.label))
    ).length;
    return { template, score: matchingFields };
  }).filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score);
  return candidates.length > 0 && candidates[0].score !== candidates[1]?.score
    ? candidates[0].template
    : undefined;
}

function savedTemplateValue(templateData: TicketTemplateValue[], field: TicketTemplateField) {
  return templateData.find((saved) =>
    normalizeTemplateFieldKey(saved.key) === normalizeTemplateFieldKey(field.key)
    || normalizeTemplateFieldKey(saved.label) === normalizeTemplateFieldKey(field.key)
  )?.value ?? "";
}

function inheritedJobCardValue(templateData: TicketTemplateValue[], field: JobCardTemplateFieldKey) {
  return templateData.find((saved) =>
    jobCardFieldForTemplateField(normalizeTemplateFieldKey(saved.key)) === field
    || jobCardFieldForTemplateField(normalizeTemplateFieldKey(saved.label)) === field
  )?.value;
}

async function apiRequest<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(getApiUrl(path), {
    method,
    headers: body === undefined
      ? getAuthHeaders()
      : { ...getAuthHeaders(), "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Request failed (HTTP ${response.status}).`);
  return payload as T;
}

export default function ServiceWorkflowPage() {
  const { user } = useSupportUser();
  const isManager = user?.role === "admin" || user?.role === "supervisor";
  const canTriage = isManager || user?.department === "scheduling";
  const canManageSoftware = isManager || user?.department === "software_support";
  const canManageAccounts = isManager || user?.department === "accounts";
  const organizationsQuery = useListOrganizations({ limit: 200 }, {
    query: { enabled: isManager, queryKey: getListOrganizationsQueryKey({ limit: 200 }) },
  });
  const contactsQuery = useListContacts({ limit: 500 }, {
    query: { enabled: isManager, queryKey: getListContactsQueryKey({ limit: 500 }) },
  });
  const templatesQuery = useListTicketTemplates();
  const organizations = Array.isArray(organizationsQuery.data?.data) ? organizationsQuery.data.data : [];
  const contacts = Array.isArray(contactsQuery.data?.data) ? contactsQuery.data.data : [];
  const ticketTemplates = Array.isArray(templatesQuery.data) ? templatesQuery.data : [];
  const { uploadFile, isUploading } = useUpload();
  const [mode, setMode] = useState<"manager" | "technician">("manager");
  const [rows, setRows] = useState<ServiceRow[]>([]);
  const [stageTotals, setStageTotals] = useState<Record<Stage, number> | null>(null);
  const [technicianCards, setTechnicianCards] = useState<JobCard[]>([]);
  const [technicianName, setTechnicianName] = useState("");
  const [technicians, setTechnicians] = useState<Technician[]>([]);
  const [loading, setLoading] = useState(true);
  const [queueError, setQueueError] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [newTicket, setNewTicket] = useState({
    organizationId: "",
    contactId: "",
    serviceType: "new_install",
    priority: "medium",
    channel: "phone",
    description: "",
    siteId: "",
    fleetNum: "",
    reg: "",
    deviceId: "",
    deviceType: "",
    deviceCell: "",
    trackingImei: "",
    trackingType: "",
    trackingCellNum: "",
    make: "",
    model: "",
    colour: "",
    vin: "",
    engine: "",
    odo: "",
    cameraChannels: "",
  });
  const [sites, setSites] = useState<Array<{ id: number; name: string; address: string }>>([]);
  const [sitesError, setSitesError] = useState("");
  const [trackingDeviceTypes, setTrackingDeviceTypes] = useState<Array<{ id: number; name: string }>>([]);
  const [cameraDeviceTypes, setCameraDeviceTypes] = useState<Array<{ id: number; name: string }>>([]);
  const [deviceTypesError, setDeviceTypesError] = useState("");
  const [deviceTypesRetry, setDeviceTypesRetry] = useState(0);
  const [ticketDetail, setTicketDetail] = useState<TicketDetail | null>(null);
  const [cardDetail, setCardDetail] = useState<JobCard | null>(null);
  const [editJobCardOpen, setEditJobCardOpen] = useState(false);
  const [editJobCardForm, setEditJobCardForm] = useState<JobCardEditForm | null>(null);
  const [selectedJobCardTemplateId, setSelectedJobCardTemplateId] = useState("none");
  const [templateFieldValues, setTemplateFieldValues] = useState<Record<string, string>>({});
  const [scheduleForm, setScheduleForm] = useState({
    fieldAgentId: "",
    scheduledAt: localDateTimeValue(),
    fleetNum: "",
    reg: "",
    deviceId: "",
    deviceType: "",
    deviceCell: "",
    trackingImei: "",
    trackingType: "",
    trackingCellNum: "",
    make: "",
    model: "",
    colour: "",
    vesa: "",
  });
  const [assignmentForms, setAssignmentForms] = useState<Record<number, { fieldAgentId: string; scheduledAt: string }>>({});
  const [softwareResult, setSoftwareResult] = useState<"verified" | "not_required" | "failed">("verified");
  const [triageForm, setTriageForm] = useState({
    workType: "field_visit" as "remote" | "software_only" | "field_visit",
    workScope: "",
    conversionReason: "",
    siteName: "",
    siteAddress: "",
    reg: "",
    fleetNum: "",
    deviceId: "",
  });
  const [preparationStatus, setPreparationStatus] = useState<"prepared" | "not_required">("prepared");
  const [preparationNotes, setPreparationNotes] = useState("");
  const [accountsStatus, setAccountsStatus] = useState("pending");
  const [accountsReason, setAccountsReason] = useState("");
  const [accountsChecklist, setAccountsChecklist] = useState<Record<string, "done" | "not_applicable">>({
    stockReconciled: "done",
    pricingPresent: "done",
    recurringBillingHandled: "done",
    invoiceIssuedOrScheduled: "done",
  });
  const [softwareExceptionOwners, setSoftwareExceptionOwners] = useState<Array<{
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
  }>>([]);
  const [softwareExceptionError, setSoftwareExceptionError] = useState("");
  const [softwareExceptionForm, setSoftwareExceptionForm] = useState({
    reason: "",
    ownerUserId: "",
    dueAt: localDateTimeValue(new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()),
  });
  const [riskAcceptanceReason, setRiskAcceptanceReason] = useState("");
  const [reverseConversionOpen, setReverseConversionOpen] = useState(false);
  const [reverseConversionReason, setReverseConversionReason] = useState("");
  const [reverseConversionDepartment, setReverseConversionDepartment] = useState("technical_support");
  const [softwareForm, setSoftwareForm] = useState({
    platform: "pilot",
    reason: "",
    notes: "",
    vin: "",
    engine: "",
    odo: "",
    cameraChannels: "",
  });
  const [resolutionNote, setResolutionNote] = useState("");
  const [jobHours, setJobHours] = useState("");
  const [jobNotes, setJobNotes] = useState("");
  const [jobPhotos, setJobPhotos] = useState<JobPhoto[]>([]);
  const [noStockUsed, setNoStockUsed] = useState(false);
  const [usedStock, setUsedStock] = useState<Array<{ stockItemId: string; quantity: string }>>([{ stockItemId: "", quantity: "1" }]);
  const [failureReason, setFailureReason] = useState("");
  const [unlockReason, setUnlockReason] = useState("");
  const [isDrawing, setIsDrawing] = useState(false);
  const signatureCanvas = useRef<HTMLCanvasElement>(null);
  const initialTicketOpened = useRef(false);
  const [queueSearch, setQueueSearch] = useState(() => new URLSearchParams(window.location.search).get("q") ?? "");
  const [stageFilter, setStageFilter] = useState(() => {
    const value = new URLSearchParams(window.location.search).get("stage") ?? "all";
    return value === "all" || stageOptions.some(([stage]) => stage === value) ? value : "all";
  });
  const [typeFilter, setTypeFilter] = useState(() => {
    const value = new URLSearchParams(window.location.search).get("type") ?? "all";
    return value === "all" || serviceTypeOptions.some(([option]) => option === value) ? value : "all";
  });
  const [assigneeFilter, setAssigneeFilter] = useState(() => {
    const value = new URLSearchParams(window.location.search).get("assignee") ?? "all";
    return value === "all" || value === "unassigned" || (/^\d+$/.test(value) && Number(value) > 0) ? value : "all";
  });
  const [queueSort, setQueueSort] = useState<"updated" | "age">(() =>
    new URLSearchParams(window.location.search).get("sort") === "age" ? "age" : "updated"
  );

  useEffect(() => {
    if (!canManageSoftware) return;
    let active = true;
    void apiRequest<{ users: typeof softwareExceptionOwners }>("/api/service-workflow/software-exception-owners")
      .then(({ users }) => {
        if (active) {
          setSoftwareExceptionOwners(users);
          setSoftwareExceptionError("");
        }
      })
      .catch((loadError: unknown) => {
        if (active) setSoftwareExceptionError(loadError instanceof Error ? loadError.message : "Unable to load Software verification owners.");
      });
    return () => { active = false; };
  }, [canManageSoftware]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    for (const key of ["q", "stage", "type", "assignee", "sort"]) params.delete(key);
    if (queueSearch.trim()) params.set("q", queueSearch.trim());
    if (stageFilter !== "all") params.set("stage", stageFilter);
    if (typeFilter !== "all") params.set("type", typeFilter);
    if (assigneeFilter !== "all") params.set("assignee", assigneeFilter);
    if (queueSort !== "updated") params.set("sort", queueSort);
    const query = params.toString();
    const nextUrl = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
    window.history.replaceState(window.history.state, "", nextUrl);
  }, [assigneeFilter, queueSearch, queueSort, stageFilter, typeFilter]);

  const stageCounts = useMemo(() => {
    const counts = Object.fromEntries(stageOptions.map(([stage]) => [stage, 0])) as Record<Stage, number>;
    for (const row of rows) counts[row.stage] = (counts[row.stage] ?? 0) + 1;
    return stageTotals ?? counts;
  }, [rows, stageTotals]);
  const allStageCount = stageOptions.reduce((total, [stage]) => total + stageCounts[stage], 0);

  const filteredRows = rows;

  const filteredTechnicianCards = useMemo(() => {
    const search = queueSearch.trim().toLowerCase();
    return technicianCards.filter((card) => {
      if (!search) return true;
      const jobCardNumber = `jc-${String(card.cardNumber).padStart(3, "0")} ${card.cardNumber}`;
      return [
        card.ticket?.subject,
        card.ticket?.organizationName,
        card.ticket?.contactName,
        jobCardNumber,
      ].some((value) => value?.toLowerCase().includes(search));
    }).sort((a, b) => {
      const aDate = queueSort === "age" ? a.createdAt : a.updatedAt;
      const bDate = queueSort === "age" ? b.createdAt : b.updatedAt;
      return queueSort === "age"
        ? Date.parse(aDate ?? "") - Date.parse(bDate ?? "")
        : Date.parse(bDate ?? "") - Date.parse(aDate ?? "");
    });
  }, [queueSearch, queueSort, technicianCards]);

  const hasQueueFilters = Boolean(
    queueSearch.trim() || stageFilter !== "all" || typeFilter !== "all" || assigneeFilter !== "all" || queueSort !== "updated",
  );
  const clearQueueFilters = () => {
    setQueueSearch("");
    setStageFilter("all");
    setTypeFilter("all");
    setAssigneeFilter("all");
    setQueueSort("updated");
  };

  const loadQueue = async () => {
    setLoading(true);
    setQueueError("");
    try {
      const params = new URLSearchParams();
      if (mode === "manager") {
        if (queueSearch.trim()) params.set("q", queueSearch.trim());
        if (stageFilter !== "all") params.set("stage", stageFilter);
        if (typeFilter !== "all") params.set("type", typeFilter);
        if (assigneeFilter !== "all") params.set("assigneeId", assigneeFilter);
        params.set("sortBy", queueSort === "age" ? "createdAt" : "updatedAt");
        params.set("sortDir", queueSort === "age" ? "asc" : "desc");
      }
      const query = params.toString();
      const payload = await apiRequest<{
        mode: "manager" | "technician";
        data: ServiceRow[] | JobCard[];
        technician?: { name: string };
        stageCounts?: Array<{ stage: Stage; count: number }>;
      }>(`/api/service-workflow${query ? `?${query}` : ""}`);
      setMode(payload.mode);
      if (payload.mode === "manager") {
        setRows(payload.data as ServiceRow[]);
        setTechnicianCards([]);
        setTechnicianName("");
        const nextStageTotals = Object.fromEntries(stageOptions.map(([stage]) => [stage, 0])) as Record<Stage, number>;
        for (const stageCount of payload.stageCounts ?? []) {
          if (stageCount.stage in stageLabels) nextStageTotals[stageCount.stage] = stageCount.count;
        }
        setStageTotals(nextStageTotals);
        if (canTriage) {
          const techPayload = await apiRequest<{ fieldAgents: Technician[] }>("/api/service-workflow/technicians");
          setTechnicians(techPayload.fieldAgents.filter((fieldAgent) => fieldAgent.userId));
        } else {
          setTechnicians([]);
        }
      } else {
        setTechnicianCards(payload.data as JobCard[]);
        setTechnicianName(payload.technician?.name ?? "");
        setStageTotals(null);
        setStageFilter("all");
        setTypeFilter("all");
        setAssigneeFilter("all");
      }
    } catch (loadError) {
      setQueueError(loadError instanceof Error ? loadError.message : "Unable to load Service Tickets.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timeout = window.setTimeout(() => void loadQueue(), queueSearch ? 250 : 0);
    return () => window.clearTimeout(timeout);
  }, [assigneeFilter, canTriage, queueSearch, queueSort, stageFilter, typeFilter]);

  useEffect(() => {
    const loadDeviceTypes = async () => {
      try {
        const [trackingResponse, cameraResponse] = await Promise.all([
          fetch(getApiUrl("/api/device-types?category=tracking"), { headers: getAuthHeaders() }),
          fetch(getApiUrl("/api/device-types?category=camera"), { headers: getAuthHeaders() }),
        ]);
        if (!trackingResponse.ok || !cameraResponse.ok) {
          throw new Error("Device types could not be loaded.");
        }
        const [trackingData, cameraData] = await Promise.all([trackingResponse.json(), cameraResponse.json()]);
        setTrackingDeviceTypes(Array.isArray(trackingData) ? trackingData : []);
        setCameraDeviceTypes(Array.isArray(cameraData) ? cameraData : []);
        setDeviceTypesError("");
      } catch (loadError) {
        setDeviceTypesError(loadError instanceof Error ? loadError.message : "Device types could not be loaded.");
      }
    };
    void loadDeviceTypes();
  }, [deviceTypesRetry]);

  useEffect(() => {
    const organizationId = Number(newTicket.organizationId);
    setNewTicket((current) => ({ ...current, contactId: "", siteId: "" }));
    setSites([]);
    setSitesError("");
    if (!Number.isSafeInteger(organizationId) || organizationId < 1) return;
    let active = true;
    void apiRequest<Array<{ id: number; name: string; address: string }>>(`/api/organizations/${organizationId}/sites`)
      .then((result) => {
        if (active) setSites(result);
      })
      .catch((loadError: unknown) => {
        if (active) setSitesError(loadError instanceof Error ? loadError.message : "Unable to load service sites.");
      });
    return () => { active = false; };
  }, [newTicket.organizationId]);

  const visibleContacts = contacts.filter((contact) => contact.organizationId === Number(newTicket.organizationId));

  const openTicket = async (ticketId: number) => {
    setError("");
    try {
      const detail = await apiRequest<TicketDetail>(`/api/service-workflow/${ticketId}`);
      setTicketDetail(detail);
      const prefilledSchedule = getSchedulingPrefill(
        detail.ticket,
        detail.jobCards,
        localDateTimeValue(),
      );
      setScheduleForm({
        ...prefilledSchedule,
        scheduledAt: localDateTimeValue(prefilledSchedule.scheduledAt),
      });
      setResolutionNote(detail.workflow.resolutionNote ?? "");
      setSoftwareResult("verified");
      setTriageForm({
        workType: detail.workflow.workType ?? "field_visit",
        workScope: detail.workflow.workScope ?? detail.ticket.description ?? "",
        conversionReason: detail.workflow.conversionReason ?? "",
        siteName: detail.ticket.siteName ?? "",
        siteAddress: detail.ticket.siteAddress ?? "",
        reg: detail.ticket.reg ?? "",
        fleetNum: detail.ticket.fleetNum ?? "",
        deviceId: detail.ticket.deviceId ?? "",
      });
      setPreparationStatus(detail.workflow.softwarePreparationStatus === "not_required" ? "not_required" : "prepared");
      setPreparationNotes(detail.workflow.softwarePreparationNotes ?? "");
      setAccountsStatus(detail.workflow.accountsStatus ?? "pending");
      setAccountsReason(detail.workflow.accountsReason ?? "");
      setAccountsChecklist(detail.workflow.accountsChecklist ?? {
        stockReconciled: "done",
        pricingPresent: "done",
        recurringBillingHandled: "done",
        invoiceIssuedOrScheduled: "done",
      });
      setSoftwareForm({
        platform: "pilot",
        reason: "",
        notes: "",
        vin: detail.workflow.softwareVin ?? detail.ticket.vin ?? "",
        engine: detail.workflow.softwareEngineNo ?? detail.ticket.engine ?? "",
        odo: detail.workflow.softwareOdo ?? detail.ticket.odo ?? "",
        cameraChannels: detail.workflow.softwareCameraChannels ?? "",
      });
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : "Unable to load this Service Ticket.");
    }
  };

  useEffect(() => {
    if (!isManager || mode !== "manager" || loading || initialTicketOpened.current) return;
    const ticketId = Number(new URLSearchParams(window.location.search).get("ticketId"));
    if (!Number.isSafeInteger(ticketId) || ticketId < 1) return;
    initialTicketOpened.current = true;
    void openTicket(ticketId);
  }, [isManager, loading, mode]);

  const openJobCard = async (jobCardId: number, startInEditMode = false) => {
    setError("");
    try {
      const payload = await apiRequest<{ jobCard: JobCard }>(`/api/service-workflow/job-cards/${jobCardId}`);
      const inheritedTemplate = resolveJobCardTemplate(payload.jobCard.ticket, ticketTemplates);
      setCardDetail(payload.jobCard);
      setEditJobCardOpen(startInEditMode);
      setSelectedJobCardTemplateId(
        payload.jobCard.ticket?.ticketTemplateId != null
          ? String(payload.jobCard.ticket.ticketTemplateId)
          : inheritedTemplate ? String(inheritedTemplate.id) : "none",
      );
      setTemplateFieldValues(Object.fromEntries((payload.jobCard.ticket?.templateData ?? []).flatMap((field) => [
        [normalizeTemplateFieldKey(field.key), field.value],
        [normalizeTemplateFieldKey(field.label), field.value],
      ])));
      const inheritedTemplateData = payload.jobCard.ticket?.templateData ?? [];
      setEditJobCardForm({
        fieldAgentId: payload.jobCard.fieldAgentId == null ? "" : String(payload.jobCard.fieldAgentId),
        scheduledAt: localDateTimeValue(payload.jobCard.scheduledAt),
        fleetNum: inheritedJobCardValue(inheritedTemplateData, "fleetNum") ?? payload.jobCard.fleetNum ?? "",
        reg: inheritedJobCardValue(inheritedTemplateData, "reg") ?? payload.jobCard.reg ?? "",
        deviceId: inheritedJobCardValue(inheritedTemplateData, "deviceId") ?? payload.jobCard.deviceId ?? "",
        deviceType: inheritedJobCardValue(inheritedTemplateData, "deviceType") ?? payload.jobCard.deviceType ?? "",
        deviceCell: inheritedJobCardValue(inheritedTemplateData, "deviceCell") ?? payload.jobCard.deviceCell ?? "",
        trackingImei: inheritedJobCardValue(inheritedTemplateData, "trackingImei") ?? payload.jobCard.trackingImei ?? "",
        trackingType: inheritedJobCardValue(inheritedTemplateData, "trackingType") ?? payload.jobCard.trackingType ?? "",
        trackingCellNum: inheritedJobCardValue(inheritedTemplateData, "trackingCellNum") ?? payload.jobCard.trackingCellNum ?? "",
        make: inheritedJobCardValue(inheritedTemplateData, "make") ?? payload.jobCard.make ?? "",
        model: inheritedJobCardValue(inheritedTemplateData, "model") ?? payload.jobCard.model ?? "",
        colour: inheritedJobCardValue(inheritedTemplateData, "colour") ?? payload.jobCard.colour ?? "",
        vesa: inheritedJobCardValue(inheritedTemplateData, "vesa") ?? payload.jobCard.vesa ?? "",
        hours: inheritedJobCardValue(inheritedTemplateData, "hours") ?? payload.jobCard.hours ?? "",
        installNotes: payload.jobCard.installNotes ?? "",
        failureReason: payload.jobCard.failureReason ?? "",
        reworkReason: payload.jobCard.reworkReason ?? "",
      });
      const signatureContext = signatureCanvas.current?.getContext("2d");
      if (signatureCanvas.current && signatureContext) {
        signatureContext.clearRect(0, 0, signatureCanvas.current.width, signatureCanvas.current.height);
      }
      setJobHours(payload.jobCard.hours ?? "");
      setJobNotes(payload.jobCard.installNotes ?? "");
      setJobPhotos(payload.jobCard.photos ?? []);
      setFailureReason(payload.jobCard.failureReason ?? "");
      setUnlockReason("");
      setNoStockUsed(false);
      setUsedStock([{ stockItemId: "", quantity: "1" }]);
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : "Unable to load this Job Card.");
    }
  };

  const closeDetails = () => {
    setTicketDetail(null);
    setCardDetail(null);
    setFailureReason("");
  };

  const refreshAfterAction = async (ticketId?: number, jobCardId?: number) => {
    await loadQueue();
    if (ticketId && (canTriage || canManageSoftware || canManageAccounts)) await openTicket(ticketId);
    if (jobCardId) await openJobCard(jobCardId);
  };

  const createServiceTicket = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const payload = await apiRequest<{ ticketId: number }>("/api/service-workflow", "POST", {
        organizationId: Number(newTicket.organizationId),
        contactId: Number(newTicket.contactId),
        serviceType: newTicket.serviceType,
        priority: newTicket.priority,
        channel: newTicket.channel,
        description: newTicket.description,
        siteId: newTicket.siteId ? Number(newTicket.siteId) : null,
        fleetNum: newTicket.fleetNum || null,
        reg: newTicket.reg || null,
        deviceId: newTicket.deviceId || null,
        deviceType: newTicket.deviceType || null,
        deviceCell: newTicket.deviceCell || null,
        trackingImei: newTicket.trackingImei || null,
        trackingType: newTicket.trackingType || null,
        trackingCellNum: newTicket.trackingCellNum || null,
        make: newTicket.make || null,
        model: newTicket.model || null,
        colour: newTicket.colour || null,
        vin: newTicket.vin || null,
        engine: newTicket.engine || null,
        odo: newTicket.odo || null,
        cameraChannels: newTicket.cameraChannels || null,
      });
      setCreateOpen(false);
      setNewTicket({
        organizationId: "",
        contactId: "",
        serviceType: "new_install",
        priority: "medium",
        channel: "phone",
        description: "",
        siteId: "",
        fleetNum: "",
        reg: "",
        deviceId: "",
        deviceType: "",
        deviceCell: "",
        trackingImei: "",
        trackingType: "",
        trackingCellNum: "",
        make: "",
        model: "",
        colour: "",
        vin: "",
        engine: "",
        odo: "",
        cameraChannels: "",
      });
      setNotice(`TKT-${payload.ticketId} created.`);
      await loadQueue();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to create the Service Ticket.");
    } finally {
      setSaving(false);
    }
  };

  const scheduleJobCard = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ticketDetail) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/service-workflow/${ticketDetail.ticket.id}/job-cards`, "POST", {
        ...scheduleForm,
        fieldAgentId: Number(scheduleForm.fieldAgentId),
        scheduledAt: new Date(scheduleForm.scheduledAt).toISOString(),
        fleetNum: scheduleForm.fleetNum || null,
        vesa: scheduleForm.vesa || null,
      });
      setNotice("Job Card assigned and scheduled.");
      await refreshAfterAction(ticketDetail.ticket.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to schedule the Job Card.");
    } finally {
      setSaving(false);
    }
  };

  const submitTriage = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ticketDetail) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/service-workflow/${ticketDetail.ticket.id}/triage`, "POST", {
        ...triageForm,
        serviceType: ticketDetail.workflow.serviceType,
        siteId: ticketDetail.ticket.siteId,
        siteName: triageForm.siteName.trim() || null,
        siteAddress: triageForm.siteAddress.trim() || null,
        fleetNum: triageForm.fleetNum.trim() || null,
        reg: triageForm.reg.trim() || null,
        deviceId: triageForm.deviceId.trim() || null,
        deviceType: ticketDetail.ticket.deviceType,
        deviceCell: ticketDetail.ticket.deviceCellNo,
        trackingImei: ticketDetail.ticket.trackingImei,
        trackingType: ticketDetail.ticket.trackingType,
        trackingCellNum: ticketDetail.ticket.trackingCellNum,
        make: ticketDetail.ticket.make,
        model: ticketDetail.ticket.model,
        colour: ticketDetail.ticket.colour,
        softwarePreparationStatus: "pending",
      });
      setNotice("Triage decision recorded.");
      await refreshAfterAction(ticketDetail.ticket.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save the triage decision.");
    } finally {
      setSaving(false);
    }
  };

  const reverseFieldWorkConversion = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ticketDetail) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/service-workflow/${ticketDetail.ticket.id}/reverse-conversion`, "POST", {
        reason: reverseConversionReason,
        department: reverseConversionDepartment,
      });
      setReverseConversionOpen(false);
      setReverseConversionReason("");
      setNotice("Field-work conversion reversed and logged.");
      await loadQueue();
      setTicketDetail(null);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to reverse the field-work conversion.");
    } finally {
      setSaving(false);
    }
  };

  const submitSoftwarePreparation = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ticketDetail) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/service-workflow/${ticketDetail.ticket.id}/software-preparation`, "POST", {
        status: preparationStatus,
        notes: preparationNotes,
      });
      setNotice("Software preparation updated.");
      await refreshAfterAction(ticketDetail.ticket.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to update Software preparation.");
    } finally {
      setSaving(false);
    }
  };

  const assignJobCard = async (jobCardId: number) => {
    const form = assignmentForms[jobCardId];
    if (!form) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/service-workflow/job-cards/${jobCardId}/assign`, "PATCH", {
        fieldAgentId: Number(form.fieldAgentId),
        scheduledAt: new Date(form.scheduledAt).toISOString(),
      });
      if (ticketDetail) await refreshAfterAction(ticketDetail.ticket.id);
      setNotice("Rework Job Card assigned to Scheduling.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to assign the Job Card.");
    } finally {
      setSaving(false);
    }
  };

  const saveJobCardDetails = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!cardDetail || !editJobCardForm) return;
    const linkedTemplate = selectedJobCardTemplateId === "none"
      ? undefined
      : ticketTemplates.find((template) => String(template.id) === selectedJobCardTemplateId);
    if (selectedJobCardTemplateId !== "none" && !linkedTemplate) {
      setError(templatesQuery.isError
        ? "The selected template could not be loaded. Retry before saving."
        : "The selected template is still loading. Try again shortly.");
      return;
    }
    const templateFields = linkedTemplate ? getTemplateFields(linkedTemplate) : [];
    const missingTemplateFields = templateFields.filter((field) => {
      const jobCardField = jobCardFieldForTemplateField(field.key);
      const value = jobCardField ? editJobCardForm[jobCardField] : templateFieldValues[field.key];
      return isRequiredTemplateField(field) && !(value ?? "").trim();
    });
    if (missingTemplateFields.length) {
      setError(`Complete required template fields: ${missingTemplateFields.map((field) => field.label).join(", ")}.`);
      return;
    }
    const templateJobCardValues: Partial<Record<JobCardTemplateFieldKey, string | null>> = {};
    if (linkedTemplate) {
      for (const key of [
        "fleetNum", "reg", "deviceId", "deviceType", "deviceCell", "trackingImei",
        "trackingType", "trackingCellNum", "make", "model", "colour", "vesa", "hours",
      ] as const) {
        templateJobCardValues[key] = null;
      }
      for (const field of templateFields) {
        const jobCardField = jobCardFieldForTemplateField(field.key);
        if (jobCardField) {
          templateJobCardValues[jobCardField] = editJobCardForm[jobCardField] || null;
        }
      }
    }
    setSaving(true);
    setError("");
    try {
      const editableAssignment = ["awaiting_scheduling", "scheduled"].includes(cardDetail.status);
      await apiRequest(`/api/service-workflow/job-cards/${cardDetail.id}`, "PATCH", {
        ...(editableAssignment ? {
          fieldAgentId: editJobCardForm.fieldAgentId ? Number(editJobCardForm.fieldAgentId) : null,
          scheduledAt: editJobCardForm.fieldAgentId && editJobCardForm.scheduledAt
            ? new Date(editJobCardForm.scheduledAt).toISOString()
            : null,
        } : {}),
        ...(linkedTemplate ? templateJobCardValues : {
          fleetNum: editJobCardForm.fleetNum || null,
          reg: editJobCardForm.reg || null,
          deviceId: editJobCardForm.deviceId || null,
          deviceType: editJobCardForm.deviceType || null,
          deviceCell: editJobCardForm.deviceCell || null,
          trackingImei: editJobCardForm.trackingImei || null,
          trackingType: editJobCardForm.trackingType || null,
          trackingCellNum: editJobCardForm.trackingCellNum || null,
          make: editJobCardForm.make || null,
          model: editJobCardForm.model || null,
          colour: editJobCardForm.colour || null,
          vesa: editJobCardForm.vesa || null,
          hours: editJobCardForm.hours || null,
        }),
        installNotes: editJobCardForm.installNotes || null,
        failureReason: editJobCardForm.failureReason || null,
        reworkReason: editJobCardForm.reworkReason || null,
        ticketTemplateId: linkedTemplate?.id ?? null,
        templateData: linkedTemplate
          ? templateFields.map((field) => {
            const jobCardField = jobCardFieldForTemplateField(field.key);
            return {
              key: field.templateKey,
              label: field.label,
              value: jobCardField ? editJobCardForm[jobCardField] : templateFieldValues[field.key] ?? "",
            };
          })
          : [],
      });
      setNotice("Job Card details updated.");
      await refreshAfterAction(cardDetail.ticketId, cardDetail.id);
      setEditJobCardOpen(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to update Job Card details.");
    } finally {
      setSaving(false);
    }
  };

  const submitSoftwareResult = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ticketDetail) return;
    setSaving(true);
    setError("");
    try {
      const body = softwareResult === "verified"
        ? {
          action: "verified",
          platform: softwareForm.platform,
          notes: softwareForm.notes,
        }
        : softwareResult === "not_required"
          ? { action: "not_required", reason: softwareForm.reason, notes: softwareForm.notes }
          : { action: "failed", reason: softwareForm.reason, notes: softwareForm.notes };
      await apiRequest(`/api/service-workflow/${ticketDetail.ticket.id}/software`, "POST", body);
      setNotice(softwareResult === "verified"
        ? "Software verified."
        : softwareResult === "not_required"
          ? "Software verification marked not required."
          : "Software verification failed; the visit has been returned to troubleshooting or follow-up.");
      await refreshAfterAction(ticketDetail.ticket.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save the Software result.");
    } finally {
      setSaving(false);
    }
  };

  const submitSoftwareException = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ticketDetail) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/service-workflow/${ticketDetail.ticket.id}/software-exception`, "POST", {
        reason: softwareExceptionForm.reason,
        ownerUserId: softwareExceptionForm.ownerUserId,
        dueAt: new Date(softwareExceptionForm.dueAt).toISOString(),
      });
      setNotice("Post-visit Software verification exception recorded with an owner and due time.");
      await refreshAfterAction(ticketDetail.ticket.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to approve the Software verification exception.");
    } finally {
      setSaving(false);
    }
  };

  const acceptSoftwareRisk = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ticketDetail) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/service-workflow/${ticketDetail.ticket.id}/software-risk-acceptance`, "POST", {
        reason: riskAcceptanceReason,
      });
      setNotice("Software verification risk acceptance recorded.");
      await refreshAfterAction(ticketDetail.ticket.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to accept the Software verification risk.");
    } finally {
      setSaving(false);
    }
  };

  const submitAccountsDisposition = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ticketDetail) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/service-workflow/${ticketDetail.ticket.id}/accounts`, "POST", {
        status: accountsStatus,
        reason: accountsReason,
        ...(accountsStatus === "cleared" ? { checklist: accountsChecklist } : {}),
      });
      setNotice("Accounts disposition recorded.");
      await refreshAfterAction(ticketDetail.ticket.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save the Accounts disposition.");
    } finally {
      setSaving(false);
    }
  };

  const closeServiceTicket = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ticketDetail) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/service-workflow/${ticketDetail.ticket.id}/close`, "POST", { resolutionNote });
      setNotice("Service Ticket closed.");
      await refreshAfterAction(ticketDetail.ticket.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to close the Service Ticket.");
    } finally {
      setSaving(false);
    }
  };

  const startJobCard = async () => {
    if (!cardDetail) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/service-workflow/job-cards/${cardDetail.id}/start`, "POST", {});
      setNotice("Job Card started.");
      await refreshAfterAction(undefined, cardDetail.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to start the Job Card.");
    } finally {
      setSaving(false);
    }
  };

  const getStockPayload = () => usedStock
    .filter((line) => line.stockItemId)
    .map((line) => ({ stockItemId: Number(line.stockItemId), quantity: Number(line.quantity) }));

  const completeJobCard = async () => {
    if (!cardDetail) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/service-workflow/job-cards/${cardDetail.id}/complete`, "POST", {
        hours: Number(jobHours),
        installNotes: jobNotes,
        stockUsed: noStockUsed ? [] : getStockPayload(),
        noStockUsed,
        photos: jobPhotos,
      });
      setNotice("Hardware work completed. Software verification and client sign-off are tracked separately.");
      await refreshAfterAction(undefined, cardDetail.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to complete the Job Card.");
    } finally {
      setSaving(false);
    }
  };

  const failJobCard = async () => {
    if (!cardDetail) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/service-workflow/job-cards/${cardDetail.id}/fail`, "POST", {
        reason: failureReason,
        hours: jobHours ? Number(jobHours) : undefined,
        installNotes: jobNotes || undefined,
        stockUsed: getStockPayload(),
        photos: jobPhotos,
      });
      setNotice("Visit marked failed and returned to Scheduling. A new Job Card is required for the revisit.");
      setCardDetail(null);
      await loadQueue();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to record the failed visit.");
    } finally {
      setSaving(false);
    }
  };

  const signaturePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    const canvas = signatureCanvas.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    canvas.setPointerCapture(event.pointerId);
    const bounds = canvas.getBoundingClientRect();
    context.beginPath();
    context.moveTo(
      (event.clientX - bounds.left) * (canvas.width / bounds.width),
      (event.clientY - bounds.top) * (canvas.height / bounds.height),
    );
    context.lineWidth = 3;
    context.lineCap = "round";
    context.strokeStyle = "#111827";
    setIsDrawing(true);
  };

  const signaturePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = signatureCanvas.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const bounds = canvas.getBoundingClientRect();
    context.lineTo(
      (event.clientX - bounds.left) * (canvas.width / bounds.width),
      (event.clientY - bounds.top) * (canvas.height / bounds.height),
    );
    context.stroke();
  };

  const saveSignature = async () => {
    if (!cardDetail || !signatureCanvas.current) return;
    const canvas = signatureCanvas.current;
    if (!canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data.some((value, index) => index % 4 === 3 && value > 0)) {
      setError("Capture the client's signature before saving sign-off.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Signature image could not be created.");
      const file = new File([blob], `JC-${cardDetail.ticketId}-${cardDetail.cardNumber}-signature.png`, { type: "image/png" });
      const uploaded = await uploadFile(file);
      if (!uploaded) throw new Error("Signature image upload failed.");
      await apiRequest(`/api/service-workflow/job-cards/${cardDetail.id}/signature`, "POST", { objectPath: uploaded.objectPath });
      setNotice("Client sign-off recorded for this visit.");
      await refreshAfterAction(undefined, cardDetail.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save the client signature.");
    } finally {
      setSaving(false);
      setIsDrawing(false);
    }
  };

  const unlockJobCard = async () => {
    if (!cardDetail) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/service-workflow/job-cards/${cardDetail.id}/unlock`, "POST", { reason: unlockReason });
      setNotice("A new follow-up visit is required. The signed-off visit remains in history.");
      await refreshAfterAction(ticketDetail?.ticket.id, cardDetail.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to unlock the Job Card.");
    } finally {
      setSaving(false);
    }
  };

  const setStockLine = (index: number, key: "stockItemId" | "quantity", value: string) => {
    setUsedStock((current) => current.map((line, lineIndex) =>
      lineIndex === index ? { ...line, [key]: value } : line,
    ));
  };

  const cardTemplate = editJobCardOpen
    ? ticketTemplates.find((template) => String(template.id) === selectedJobCardTemplateId)
    : resolveJobCardTemplate(cardDetail?.ticket, ticketTemplates);
  const cardTemplateFields = cardTemplate ? getTemplateFields(cardTemplate) : [];

  const selectJobCardTemplate = (templateId: string) => {
    setSelectedJobCardTemplateId(templateId);
    if (templateId === "none") {
      setTemplateFieldValues({});
      return;
    }
    const template = ticketTemplates.find((candidate) => String(candidate.id) === templateId);
    if (!template) return;
    const savedValues = new Map<string, string>();
    for (const savedField of cardDetail?.ticket?.templateData ?? []) {
      const value = String(savedField.value ?? "");
      savedValues.set(normalizeTemplateFieldKey(savedField.key), value);
      savedValues.set(normalizeTemplateFieldKey(savedField.label), value);
    }
    const fields = getTemplateFields(template);
    const values = Object.fromEntries(fields.map((field) => [
      field.key,
      savedValues.get(normalizeTemplateFieldKey(field.templateKey))
        ?? savedValues.get(normalizeTemplateFieldKey(field.label))
        ?? field.value
        ?? "",
    ]));
    setTemplateFieldValues(values);
    const mappedValues: Partial<JobCardEditForm> = {};
    for (const field of fields) {
      const jobCardField = jobCardFieldForTemplateField(field.key);
      if (jobCardField) mappedValues[jobCardField] = values[field.key];
    }
    setEditJobCardForm((current) => current && ({ ...current, ...mappedValues }));
  };

  const uploadJobPhoto = async (file: File) => {
    setError("");
    try {
      const uploaded = await uploadFile(file);
      if (!uploaded) throw new Error("Photo upload failed.");
      setJobPhotos((current) => [...current, {
        name: uploaded.metadata.name,
        size: uploaded.metadata.size,
        contentType: uploaded.metadata.contentType,
        objectPath: uploaded.objectPath,
        uploadedAt: new Date().toISOString(),
      }]);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Unable to upload the visit photo.");
    }
  };

  return (
    <AppLayout>
      <div className="flex-1 space-y-6 overflow-y-auto p-6 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Service Tickets</h1>
            <p className="text-muted-foreground">
              {mode === "technician" ? `Your Job Card Queue${technicianName ? ` · ${technicianName}` : ""}` : "Schedule Job Cards, manage software, and close completed service tickets."}
            </p>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => void loadQueue()} disabled={loading}>
              {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              Refresh
            </Button>
            {isManager && (
              <Button type="button" onClick={() => setCreateOpen(true)}>
                <Plus className="mr-2 h-4 w-4" /> New Service Ticket
              </Button>
            )}
          </div>
        </div>

        {error && <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</div>}
        {notice && <div role="status" className="rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm">{notice}</div>}

        {queueError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
            <span>{queueError}</span>
            <Button type="button" variant="outline" onClick={() => void loadQueue()} disabled={loading}>
              {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              Retry
            </Button>
          </div>
        ) : loading ? (
          mode === "manager" ? (
            <Card>
              <CardHeader><CardTitle>Service Ticket Queue</CardTitle></CardHeader>
              <CardContent>
                <div className="animate-pulse space-y-3" aria-label="Loading Service Tickets">
                  {Array.from({ length: 6 }, (_, index) => (
                    <div key={index} className="grid grid-cols-4 gap-4 border-b py-3 last:border-0 md:grid-cols-8">
                      {Array.from({ length: 8 }, (_, cell) => <div key={cell} className="h-4 rounded bg-muted" />)}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Loading Job Cards">
              {Array.from({ length: 6 }, (_, index) => <div key={index} className="h-40 animate-pulse rounded-lg bg-muted" />)}
            </div>
          )
        ) : mode === "manager" ? (
          <Card>
            <CardHeader className="space-y-4">
              <CardTitle>Service Ticket Queue</CardTitle>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Filter Service Tickets by Stage">
                <Button type="button" size="sm" variant={stageFilter === "all" ? "default" : "outline"} aria-pressed={stageFilter === "all"} onClick={() => setStageFilter("all")}>
                  All <span className="ml-1 tabular-nums">{allStageCount}</span>
                </Button>
                {stageOptions.map(([stage, label]) => (
                  <Button key={stage} type="button" size="sm" variant={stageFilter === stage ? "default" : "outline"} aria-pressed={stageFilter === stage} onClick={() => setStageFilter(stage)}>
                    {label} <span className="ml-1 tabular-nums">{stageCounts[stage]}</span>
                  </Button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-56 flex-1">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    aria-label="Search Service Tickets"
                    placeholder="Search ticket, organisation, contact or JC"
                    value={queueSearch}
                    onChange={(event) => setQueueSearch(event.target.value)}
                    className="pl-9"
                  />
                </div>
                <Select value={typeFilter} onValueChange={setTypeFilter}>
                  <SelectTrigger className="w-40" aria-label="Filter by Type"><SelectValue placeholder="All Types" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Types</SelectItem>
                    {serviceTypeOptions.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={assigneeFilter} onValueChange={setAssigneeFilter}>
                  <SelectTrigger className="w-48" aria-label="Filter by Technician"><SelectValue placeholder="All Technicians" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Technicians</SelectItem>
                    <SelectItem value="unassigned">Unassigned</SelectItem>
                    {technicians.map((technician) => <SelectItem key={technician.id} value={String(technician.id)}>{technician.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={queueSort} onValueChange={(value) => setQueueSort(value as "updated" | "age")}>
                  <SelectTrigger className="w-48" aria-label="Sort Service Tickets"><ArrowUpDown className="mr-2 h-4 w-4" /><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="updated">Updated (Newest First)</SelectItem>
                    <SelectItem value="age">Age (Oldest First)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardHeader>
            <CardContent>
              {filteredRows.length ? (
                <div className="max-h-[65vh] overflow-auto rounded-md border">
                  <Table className="min-w-[1120px] text-sm">
                    <TableHeader className="sticky top-0 z-10 bg-background">
                      <TableRow>
                        <TableHead>Ticket</TableHead>
                        <TableHead>Organisation / Contact</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Stage</TableHead>
                        <TableHead>Owner / Next Action</TableHead>
                        <TableHead>Latest JC</TableHead>
                        <TableHead>Age</TableHead>
                        <TableHead>Updated</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredRows.map((row) => (
                        <TableRow
                          key={row.ticketId}
                          tabIndex={0}
                          role="link"
                          aria-label={`Open Service Ticket ${row.subject || row.ticketId}`}
                          className="cursor-pointer"
                          onClick={() => void openTicket(row.ticketId)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              void openTicket(row.ticketId);
                            }
                          }}
                        >
                          <TableCell className="max-w-64 truncate font-medium">
                            {row.subject || `Ticket #${row.ticketId}`}
                            {row.source === "ticket_assignment" && <span className="ml-2 text-xs font-normal text-muted-foreground">Standard Ticket</span>}
                          </TableCell>
                          <TableCell>
                            <span className="block max-w-56 truncate">{row.organizationName || "No Organisation"}</span>
                            <span className="block max-w-56 truncate text-xs text-muted-foreground">{row.contactName || "No Contact"}</span>
                          </TableCell>
                          <TableCell>{serviceTypeOptions.find(([value]) => value === row.serviceType)?.[1] ?? row.serviceType}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className={serviceStatusClass(row.stage)}>{stageLabels[row.stage] ?? row.stage}</Badge>
                          </TableCell>
                          <TableCell>
                            {row.lastJobCard?.fieldAgentName ? (
                              <span className="flex items-center gap-2">
                                <Avatar className="h-7 w-7"><AvatarFallback className="text-[10px]">{getInitials(row.lastJobCard.fieldAgentName)}</AvatarFallback></Avatar>
                                <span className="max-w-36 truncate">{row.lastJobCard.fieldAgentName}</span>
                              </span>
                            ) : <span className="text-muted-foreground">Unassigned</span>}
                          </TableCell>
                          <TableCell>
                            {row.lastJobCard ? (
                              <span className="flex items-center gap-2">
                                <span className="font-medium">JC-{String(row.lastJobCard.cardNumber).padStart(3, "0")}</span>
                                <Badge variant="outline" className={`capitalize ${serviceStatusClass(row.lastJobCard.status)}`}>
                                  {row.lastJobCard.status.replaceAll("_", " ")}
                                </Badge>
                              </span>
                            ) : <span className="text-muted-foreground">No JC</span>}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <time dateTime={row.createdAt} title={formatDateTime(row.createdAt)}>{queueRelativeTime(row.createdAt)}</time>
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-muted-foreground">
                            <time dateTime={row.updatedAt} title={formatDateTime(row.updatedAt)}>{queueRelativeTime(row.updatedAt)}</time>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <div className="py-10 text-center">
                  <p className="text-sm text-muted-foreground">
                    {hasQueueFilters ? "No Service Tickets match these filters." : "No Service Tickets are available in the queue."}
                  </p>
                  {hasQueueFilters && <Button type="button" variant="outline" size="sm" className="mt-3" onClick={clearQueueFilters}>Clear Filters</Button>}
                </div>
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-56 flex-1">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input aria-label="Search Job Cards" placeholder="Search ticket, organisation, contact or JC" value={queueSearch} onChange={(event) => setQueueSearch(event.target.value)} className="pl-9" />
              </div>
              <Select value={queueSort} onValueChange={(value) => setQueueSort(value as "updated" | "age")}>
                <SelectTrigger className="w-48" aria-label="Sort Job Cards"><ArrowUpDown className="mr-2 h-4 w-4" /><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="updated">Updated (Newest First)</SelectItem>
                  <SelectItem value="age">Age (Oldest First)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {filteredTechnicianCards.length ? (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {filteredTechnicianCards.map((card) => (
                  <Card key={card.id} className="cursor-pointer transition-colors hover:bg-muted/30" onClick={() => void openJobCard(card.id)}>
                    <CardHeader className="pb-3">
                      <CardTitle className="flex items-center justify-between text-base">
                        <span>JC-{String(card.cardNumber).padStart(3, "0")} · TKT-{card.ticketId}</span>
                        <Badge variant="outline" className={`text-xs font-normal capitalize ${serviceStatusClass(card.status)}`}>{card.status.replaceAll("_", " ")}</Badge>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2 text-sm">
                      <p className="font-medium">{card.ticket?.organizationName || card.ticket?.subject || "Service Visit"}</p>
                      <p className="text-muted-foreground">{card.ticket?.contactName || "Contact not available"} · {card.ticket?.siteName || card.ticket?.siteAddress || "Site not specified"}</p>
                      <p>Reg {card.reg} · Device {card.deviceId}</p>
                      <p className="flex items-center gap-2 text-muted-foreground"><CalendarClock className="h-4 w-4" />{card.scheduledAt ? formatDateTime(card.scheduledAt) : "Not Scheduled"}</p>
                      <Button type="button" size="sm" variant="outline" onClick={(event) => { event.stopPropagation(); void openJobCard(card.id); }}>
                        Open Job Card
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : (
              <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">
                {hasQueueFilters ? "No Job Cards match these filters." : "No Job Cards are assigned to your queue."}
                {hasQueueFilters && <div><Button type="button" variant="outline" size="sm" className="mt-3" onClick={clearQueueFilters}>Clear Filters</Button></div>}
              </CardContent></Card>
            )}
          </div>
        )}
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create Service Ticket</DialogTitle>
            <DialogDescription>Capture the customer's request. Vehicle and device identifiers can be completed when Scheduling creates the first Job Card.</DialogDescription>
          </DialogHeader>
          <form onSubmit={createServiceTicket} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Organisation *</Label>
                <Select value={newTicket.organizationId} onValueChange={(organizationId) => setNewTicket((current) => ({ ...current, organizationId, contactId: "", siteId: "" }))}>
                  <SelectTrigger><SelectValue placeholder="Select Organisation" /></SelectTrigger>
                  <SelectContent>{organizations.map((organization) => <SelectItem key={organization.id} value={String(organization.id)}>{organization.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Contact *</Label>
                <Select value={newTicket.contactId} onValueChange={(contactId) => setNewTicket((current) => ({ ...current, contactId }))} disabled={!newTicket.organizationId}>
                  <SelectTrigger><SelectValue placeholder="Select Organisation first" /></SelectTrigger>
                  <SelectContent>{visibleContacts.map((contact) => <SelectItem key={contact.id} value={String(contact.id)}>{contact.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Ticket Type *</Label>
                <Select value={newTicket.serviceType} onValueChange={(serviceType) => setNewTicket((current) => ({ ...current, serviceType }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{serviceTypeOptions.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Priority *</Label>
                <Select value={newTicket.priority} onValueChange={(priority) => setNewTicket((current) => ({ ...current, priority }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="low">Low</SelectItem><SelectItem value="medium">Medium</SelectItem><SelectItem value="high">High</SelectItem><SelectItem value="urgent">Urgent</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Channel *</Label>
                <Select value={newTicket.channel} onValueChange={(channel) => setNewTicket((current) => ({ ...current, channel }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="phone">Phone</SelectItem><SelectItem value="email">Email</SelectItem><SelectItem value="whatsapp">WhatsApp</SelectItem><SelectItem value="field">Field</SelectItem><SelectItem value="system">System</SelectItem></SelectContent>
                </Select>
              </div>
              {sites.length > 0 && (
                <div className="space-y-2">
                  <Label>Service site</Label>
                  <Select value={newTicket.siteId} onValueChange={(siteId) => setNewTicket((current) => ({ ...current, siteId }))}>
                    <SelectTrigger><SelectValue placeholder="Select service site" /></SelectTrigger>
                    <SelectContent>{sites.map((site) => <SelectItem key={site.id} value={String(site.id)}>{site.name} · {site.address}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              )}
            </div>
            {sitesError && <p className="text-sm text-destructive">{sitesError}</p>}
            <div className="space-y-2"><Label>Description *</Label><Textarea required maxLength={20_000} value={newTicket.description} onChange={(event) => setNewTicket((current) => ({ ...current, description: event.target.value }))} /></div>
            <div>
              <h3 className="mb-2 text-sm font-medium">Optional Details at Initial Capture</h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {([
                  ["fleetNum", "Reg / Fleet Number"],
                  ["reg", "Registration"],
                  ["deviceId", "Device ID"],
                  ["deviceType", "Device Type"],
                  ["deviceCell", "Device Cell"],
                  ["trackingImei", "Tracker IMEI"],
                  ["trackingType", "Tracker Type"],
                  ["trackingCellNum", "Tracker Cell"],
                  ["make", "Vehicle Make"],
                  ["model", "Vehicle Model"],
                  ["colour", "Vehicle Colour"],
                  ["vin", "VIN"],
                  ["engine", "Engine Number"],
                  ["odo", "Odometer"],
                  ["cameraChannels", "Camera Channels"],
                ] as const).map(([key, label]) => (
                  <div key={key} className="space-y-1"><Label>{label}</Label><Input value={newTicket[key]} onChange={(event) => setNewTicket((current) => ({ ...current, [key]: event.target.value }))} /></div>
                ))}
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving || !newTicket.organizationId || !newTicket.contactId || !newTicket.description.trim()}>{saving ? "Creating…" : "Create Ticket"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={ticketDetail !== null} onOpenChange={(open) => !open && setTicketDetail(null)}>
        <DialogContent className="max-h-[92vh] max-w-5xl overflow-y-auto">
          {ticketDetail && (
            <>
              <DialogHeader>
                <DialogTitle>{ticketDetail.ticket.subject}</DialogTitle>
                <DialogDescription>TKT-{ticketDetail.ticket.id} · {stageLabels[ticketDetail.workflow.stage]} · {ticketDetail.contact?.name || "Contact"} · {ticketDetail.organization?.name || "Organisation"}</DialogDescription>
              </DialogHeader>
              {canTriage
                && ticketDetail.workflow.source === "ticket_conversion"
                && ticketDetail.workflow.workType === "field_visit"
                && ((ticketDetail.workflow.stage === "awaiting_scheduling" && ticketDetail.jobCards.length === 0)
                  || (ticketDetail.workflow.stage === "scheduled" && isManager && ticketDetail.jobCards.length > 0 && ticketDetail.jobCards.every((card) => card.status === "scheduled"))) && (
                <Button type="button" variant="outline" className="w-fit" onClick={() => setReverseConversionOpen(true)}>
                  Reverse Field-Work Conversion
                </Button>
              )}
              <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
                <div className="space-y-4">
                  <Card><CardHeader><CardTitle className="text-base">Customer Request</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
                    <p className="whitespace-pre-wrap">{ticketDetail.ticket.description}</p>
                    <p className="text-muted-foreground">{ticketDetail.ticket.siteName || ticketDetail.ticket.siteAddress || ticketDetail.organization?.address || "No service address on file"}</p>
                    <p className="text-muted-foreground">{ticketDetail.contact?.email || ""}{ticketDetail.contact?.phone ? ` · ${ticketDetail.contact.phone}` : ""}</p>
                    <p>Priority: {ticketDetail.ticket.priority === "normal" ? "Medium" : ticketDetail.ticket.priority} · Channel: {ticketDetail.ticket.channel}</p>
                  </CardContent></Card>
                  <Card><CardHeader><CardTitle className="text-base">Job Cards</CardTitle></CardHeader><CardContent className="space-y-3">
                    {ticketDetail.jobCards.map((card) => (
                      <div key={card.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
                        <div>
                          <p className="font-medium">JC-{String(card.cardNumber).padStart(3, "0")} · <span className="capitalize">{card.status.replaceAll("_", " ")}</span></p>
                          <p className="text-xs text-muted-foreground">{card.fieldAgent?.name || (card.status === "awaiting_scheduling" ? "Awaiting Scheduling" : "Unassigned")} {card.scheduledAt ? `· ${formatDateTime(card.scheduledAt)}` : ""}</p>
                          {card.failureReason && <p className="mt-1 text-xs text-destructive">{card.failureReason}</p>}
                          {card.reworkReason && <p className="mt-1 text-xs text-amber-700">Rework: {card.reworkReason}</p>}
                        </div>
                        <Button type="button" size="sm" variant="outline" onClick={() => void openJobCard(card.id)}>View details</Button>
                        {isManager && (
                          <Button type="button" size="sm" variant="outline" onClick={() => void openJobCard(card.id, true)}>
                            Edit details
                          </Button>
                        )}
                        {card.status === "awaiting_scheduling" && (
                          <div className="grid w-full gap-2 border-t pt-3 sm:grid-cols-[1fr_1fr_auto]">
                            <Select value={assignmentForms[card.id]?.fieldAgentId ?? ""} onValueChange={(fieldAgentId) => setAssignmentForms((current) => ({ ...current, [card.id]: { fieldAgentId, scheduledAt: current[card.id]?.scheduledAt ?? localDateTimeValue() } }))}>
                              <SelectTrigger><SelectValue placeholder="Assign Technician" /></SelectTrigger>
                              <SelectContent>{technicians.map((technician) => <SelectItem key={technician.id} value={String(technician.id)}>{technician.name}</SelectItem>)}</SelectContent>
                            </Select>
                            <Input type="datetime-local" value={assignmentForms[card.id]?.scheduledAt ?? localDateTimeValue()} onChange={(event) => setAssignmentForms((current) => ({ ...current, [card.id]: { fieldAgentId: current[card.id]?.fieldAgentId ?? "", scheduledAt: event.target.value } }))} />
                            <Button type="button" disabled={saving || !assignmentForms[card.id]?.fieldAgentId} onClick={() => void assignJobCard(card.id)}>Assign</Button>
                          </div>
                        )}
                      </div>
                    ))}
                    {!ticketDetail.jobCards.length && <p className="text-sm text-muted-foreground">No visit has been scheduled. The Ticket can remain open until all Job Card details are available.</p>}
                    {canTriage && ["intake", "triage"].includes(ticketDetail.workflow.stage) && (
                      <form onSubmit={submitTriage} className="space-y-3 rounded-md border bg-muted/20 p-4">
                        <h3 className="font-medium">Triage Decision</h3>
                        <div className="space-y-1"><Label>Work Required</Label><Select value={triageForm.workType} onValueChange={(workType: "remote" | "software_only" | "field_visit") => setTriageForm((current) => ({ ...current, workType }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="remote">Remote Support</SelectItem><SelectItem value="software_only">Software Work Only</SelectItem><SelectItem value="field_visit">Field Visit</SelectItem></SelectContent></Select></div>
                        <div className="space-y-1"><Label>Work Scope *</Label><Textarea required value={triageForm.workScope} onChange={(event) => setTriageForm((current) => ({ ...current, workScope: event.target.value }))} /></div>
                        <div className="space-y-1"><Label>Triage Reason *</Label><Textarea required value={triageForm.conversionReason} onChange={(event) => setTriageForm((current) => ({ ...current, conversionReason: event.target.value }))} /></div>
                        {triageForm.workType === "field_visit" && (
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1"><Label>Site Name *</Label><Input value={triageForm.siteName} onChange={(event) => setTriageForm((current) => ({ ...current, siteName: event.target.value }))} /></div>
                            <div className="space-y-1"><Label>Service Address *</Label><Input value={triageForm.siteAddress} onChange={(event) => setTriageForm((current) => ({ ...current, siteAddress: event.target.value }))} /></div>
                            <div className="space-y-1"><Label>Registration</Label><Input value={triageForm.reg} onChange={(event) => setTriageForm((current) => ({ ...current, reg: event.target.value }))} /></div>
                            <div className="space-y-1"><Label>Fleet Number</Label><Input value={triageForm.fleetNum} onChange={(event) => setTriageForm((current) => ({ ...current, fleetNum: event.target.value }))} /></div>
                            <div className="space-y-1"><Label>Device / Asset ID</Label><Input value={triageForm.deviceId} onChange={(event) => setTriageForm((current) => ({ ...current, deviceId: event.target.value }))} /></div>
                            <p className="self-center text-xs text-muted-foreground">An asset identifier is required except for Removal or Other work.</p>
                          </div>
                        )}
                        <Button
                          type="submit"
                          disabled={saving
                            || !triageForm.workScope.trim()
                            || !triageForm.conversionReason.trim()
                            || (triageForm.workType === "field_visit"
                              && ((!triageForm.siteName.trim() && !ticketDetail.ticket.siteId)
                                || (!triageForm.siteAddress.trim() && !ticketDetail.ticket.siteId)
                                || (!["removal", "other"].includes(ticketDetail.workflow.serviceType)
                                  && !triageForm.reg.trim()
                                  && !triageForm.fleetNum.trim()
                                  && !triageForm.deviceId.trim())))}
                        >
                          {saving ? "Saving…" : "Record Triage Decision"}
                        </Button>
                      </form>
                    )}
                    {canManageSoftware && ticketDetail.workflow.stage === "awaiting_scheduling" && (
                      <form onSubmit={submitSoftwarePreparation} className="space-y-3 rounded-md border bg-muted/20 p-4">
                        <h3 className="font-medium">Pre-Visit Software Preparation</h3>
                        <div className="space-y-1"><Label>Preparation Outcome</Label><Select value={preparationStatus} onValueChange={(status: "prepared" | "not_required") => setPreparationStatus(status)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="prepared">Prepared</SelectItem><SelectItem value="not_required">Not Required</SelectItem></SelectContent></Select></div>
                        <div className="space-y-1"><Label>{preparationStatus === "not_required" ? "Reason *" : "Preparation Notes"}</Label><Textarea required={preparationStatus === "not_required"} value={preparationNotes} onChange={(event) => setPreparationNotes(event.target.value)} /></div>
                        <Button type="submit" disabled={saving || (preparationStatus === "not_required" && !preparationNotes.trim())}>{saving ? "Saving…" : "Save Preparation"}</Button>
                      </form>
                    )}
                    {canTriage && ticketDetail.workflow.stage === "awaiting_scheduling" && ticketDetail.workflow.workType === "field_visit" && (
                      <form onSubmit={scheduleJobCard} className="space-y-3 rounded-md border bg-muted/20 p-4">
                        <h3 className="font-medium">Schedule Field Visit</h3>
                        {ticketDetail.workflow.softwarePreparationStatus === "pending" && <p className="text-sm text-amber-700">Software preparation must be completed or explicitly marked not required before scheduling.</p>}
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="space-y-1"><Label>Technician *</Label><Select value={scheduleForm.fieldAgentId} onValueChange={(fieldAgentId) => setScheduleForm((current) => ({ ...current, fieldAgentId }))}><SelectTrigger><SelectValue placeholder="Select linked Technician" /></SelectTrigger><SelectContent>{technicians.map((technician) => <SelectItem key={technician.id} value={String(technician.id)}>{technician.name}</SelectItem>)}</SelectContent></Select></div>
                          <div className="space-y-1"><Label>Scheduled Date *</Label><Input type="datetime-local" required value={scheduleForm.scheduledAt} onChange={(event) => setScheduleForm((current) => ({ ...current, scheduledAt: event.target.value }))} /></div>
                          {([
                            ["fleetNum", "Fleet Number"], ["reg", "Registration"], ["deviceId", "Device ID"],
                            ["deviceType", "Device Type"], ["deviceCell", "Device Cell"], ["trackingImei", "Tracker IMEI"],
                            ["trackingType", "Tracker Type"], ["trackingCellNum", "Tracker Cell"], ["make", "Vehicle Make"],
                            ["model", "Vehicle Model"], ["colour", "Vehicle Colour"], ["vesa", "VESA (required for installs)"],
                          ] as const).map(([key, label]) => (
                            <div key={key} className="space-y-1"><Label>{label}</Label><Input required={["deviceId", "deviceType", "deviceCell", "make", "model", "colour"].includes(key)} value={scheduleForm[key]} onChange={(event) => setScheduleForm((current) => ({ ...current, [key]: event.target.value }))} /></div>
                          ))}
                        </div>
                        <p className="text-xs text-muted-foreground">Enter at least one Registration or Fleet Number. VESA is required for New Install and Additional Unit.</p>
                        <Button type="submit" disabled={saving || ticketDetail.workflow.softwarePreparationStatus === "pending" || !scheduleForm.fieldAgentId || (!scheduleForm.reg.trim() && !scheduleForm.fleetNum.trim())}><CalendarClock className="mr-2 h-4 w-4" />{saving ? "Scheduling…" : "Create Scheduled Job Card"}</Button>
                      </form>
                    )}
                  </CardContent></Card>
                  {canManageSoftware && ["software_verification", "software_verification_pending"].includes(ticketDetail.workflow.stage) && (
                    <Card><CardHeader><CardTitle className="text-base">Software Stage</CardTitle></CardHeader><CardContent>
                      <form onSubmit={submitSoftwareResult} className="space-y-3">
                        <div className="space-y-1"><Label>Verification Outcome</Label><Select value={softwareResult} onValueChange={(value: "verified" | "not_required" | "failed") => setSoftwareResult(value)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="verified">Unit Verified Reporting</SelectItem><SelectItem value="not_required">Live Verification Not Required</SelectItem><SelectItem value="failed">Verification Failed</SelectItem></SelectContent></Select></div>
                        {softwareResult === "verified" ? (
                          <div className="space-y-1"><Label>Platform *</Label><Select value={softwareForm.platform} onValueChange={(platform) => setSoftwareForm((current) => ({ ...current, platform }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="pilot">Pilot</SelectItem><SelectItem value="cms">CMS</SelectItem><SelectItem value="pilot_cms">Pilot + CMS</SelectItem></SelectContent></Select></div>
                        ) : <div className="space-y-1"><Label>{softwareResult === "not_required" ? "Reason *" : "Failure Reason *"}</Label><Textarea required value={softwareForm.reason} onChange={(event) => setSoftwareForm((current) => ({ ...current, reason: event.target.value }))} /></div>}
                        <div className="space-y-1"><Label>Software notes</Label><Textarea value={softwareForm.notes} onChange={(event) => setSoftwareForm((current) => ({ ...current, notes: event.target.value }))} /></div>
                        <p className="text-xs text-muted-foreground">Verify reporting while the Technician is still on site wherever practical. A failed on-site check returns the visit to hardware troubleshooting.</p>
                        <Button type="submit" disabled={saving || (softwareResult !== "verified" && !softwareForm.reason.trim())}>{saving ? "Saving…" : "Save Verification"}</Button>
                      </form>
                      {ticketDetail.workflow.workType === "field_visit" && ticketDetail.workflow.stage === "software_verification" && (
                        <form onSubmit={submitSoftwareException} className="mt-5 space-y-3 border-t pt-4">
                          <h3 className="font-medium">Approve Post-Visit Exception</h3>
                          <p className="text-xs text-muted-foreground">Use only when verification cannot practically be completed before the Technician leaves. The ticket stays open until verification or formal risk acceptance.</p>
                          {softwareExceptionError && <p className="text-sm text-destructive">{softwareExceptionError}</p>}
                          <div className="space-y-1"><Label>Exception Reason *</Label><Textarea required value={softwareExceptionForm.reason} onChange={(event) => setSoftwareExceptionForm((current) => ({ ...current, reason: event.target.value }))} /></div>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1"><Label>Verification Owner *</Label><Select value={softwareExceptionForm.ownerUserId} onValueChange={(ownerUserId) => setSoftwareExceptionForm((current) => ({ ...current, ownerUserId }))}><SelectTrigger><SelectValue placeholder="Select an active staff owner" /></SelectTrigger><SelectContent>{softwareExceptionOwners.map((owner) => <SelectItem key={owner.id} value={owner.id}>{[owner.firstName, owner.lastName].filter(Boolean).join(" ") || owner.email || owner.id}</SelectItem>)}</SelectContent></Select></div>
                            <div className="space-y-1"><Label>Due Date and Time *</Label><Input type="datetime-local" required value={softwareExceptionForm.dueAt} onChange={(event) => setSoftwareExceptionForm((current) => ({ ...current, dueAt: event.target.value }))} /></div>
                          </div>
                          <Button type="submit" variant="outline" disabled={saving || !softwareExceptionForm.reason.trim() || !softwareExceptionForm.ownerUserId || !softwareExceptionForm.dueAt}>{saving ? "Saving…" : "Approve Exception"}</Button>
                        </form>
                      )}
                    </CardContent></Card>
                  )}
                  {isManager && ticketDetail.workflow.stage === "software_verification_pending" && ticketDetail.workflow.softwareStatus === "post_visit_pending" && (
                    <Card><CardHeader><CardTitle className="text-base">Manager Risk Acceptance</CardTitle></CardHeader><CardContent>
                      <form onSubmit={acceptSoftwareRisk} className="space-y-3">
                        <p className="text-sm text-muted-foreground">Risk acceptance is separate from Software verification. Record the reason before allowing the ticket to continue.</p>
                        <div className="space-y-1"><Label>Risk Acceptance Reason *</Label><Textarea required value={riskAcceptanceReason} onChange={(event) => setRiskAcceptanceReason(event.target.value)} /></div>
                        <Button type="submit" variant="destructive" disabled={saving || !riskAcceptanceReason.trim()}>{saving ? "Saving…" : "Accept Documented Risk"}</Button>
                      </form>
                    </CardContent></Card>
                  )}
                  {canManageAccounts && ticketDetail.workflow.stage === "accounts" && (
                    <Card><CardHeader><CardTitle className="text-base">Accounts / Billing</CardTitle></CardHeader><CardContent>
                      <form onSubmit={submitAccountsDisposition} className="space-y-3">
                        <div className="space-y-1"><Label>Disposition</Label><Select value={accountsStatus} onValueChange={setAccountsStatus}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="not_required">Not Required</SelectItem><SelectItem value="cleared">Cleared</SelectItem><SelectItem value="no_charge">No Charge</SelectItem>{isManager && <SelectItem value="waived">Waived (Manager)</SelectItem>}<SelectItem value="pending">Pending</SelectItem></SelectContent></Select></div>
                        {["no_charge", "waived"].includes(accountsStatus) && <div className="space-y-1"><Label>Reason *</Label><Textarea required value={accountsReason} onChange={(event) => setAccountsReason(event.target.value)} /></div>}
                        {accountsStatus === "cleared" && <div className="space-y-2">{([
                          ["stockReconciled", "Stock Reconciled"], ["pricingPresent", "Pricing Present"], ["recurringBillingHandled", "Recurring Billing Handled"], ["invoiceIssuedOrScheduled", "Invoice Issued or Scheduled"],
                        ] as const).map(([key, label]) => <div key={key} className="flex items-center justify-between gap-2"><Label>{label}</Label><Select value={accountsChecklist[key]} onValueChange={(value: "done" | "not_applicable") => setAccountsChecklist((current) => ({ ...current, [key]: value }))}><SelectTrigger className="w-44"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="done">Done</SelectItem><SelectItem value="not_applicable">Not Applicable</SelectItem></SelectContent></Select></div>)}</div>}
                        <Button type="submit" disabled={saving || (["no_charge", "waived"].includes(accountsStatus) && !accountsReason.trim())}>{saving ? "Saving…" : "Save Accounts Disposition"}</Button>
                      </form>
                    </CardContent></Card>
                  )}
                  {isManager && ticketDetail.workflow.stage === "accounts" && (
                    <Card><CardHeader><CardTitle className="text-base">Close Ticket</CardTitle></CardHeader><CardContent>
                      <form onSubmit={closeServiceTicket} className="space-y-3">
                        <div className="space-y-1"><Label>Resolution note *</Label><Textarea required value={resolutionNote} onChange={(event) => setResolutionNote(event.target.value)} /></div>
                        <p className="text-xs text-muted-foreground">Closure requires Software verification, client sign-off for field visits, and a final Accounts disposition.</p>
                        <Button type="submit" disabled={saving || !resolutionNote.trim()}>{saving ? "Closing…" : "Close Ticket"}</Button>
                      </form>
                    </CardContent></Card>
                  )}
                </div>
                <div className="space-y-4">
                  <Card><CardHeader><CardTitle className="text-base">Software Record</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
                    <p>Status: <span className="font-medium capitalize">{ticketDetail.workflow.softwareStatus.replaceAll("_", " ")}</span></p>
                    <p>Pre-Visit Preparation: <span className="font-medium capitalize">{ticketDetail.workflow.softwarePreparationStatus.replaceAll("_", " ")}</span></p>
                    <p>Platform: {ticketDetail.workflow.softwarePlatform?.replace("_", " + ") || "—"}</p>
                    <p>Unit updating: {ticketDetail.workflow.unitUpdating === true ? "Yes" : ticketDetail.workflow.unitUpdating === false ? "No" : "Not confirmed"}</p>
                    {ticketDetail.workflow.softwareUpdatedAt && <p>Updated: {formatDateTime(ticketDetail.workflow.softwareUpdatedAt)}</p>}
                    <p>VIN: {ticketDetail.workflow.softwareVin || "—"} · Engine: {ticketDetail.workflow.softwareEngineNo || "—"}</p>
                    <p>Odometer: {ticketDetail.workflow.softwareOdo || "—"} · Camera channels: {ticketDetail.workflow.softwareCameraChannels || "—"}</p>
                    {ticketDetail.workflow.softwareNotes && <p className="whitespace-pre-wrap text-muted-foreground">{ticketDetail.workflow.softwareNotes}</p>}
                    {ticketDetail.workflow.softwareExceptionReason && <p>Post-Visit Exception: {ticketDetail.workflow.softwareExceptionReason}{ticketDetail.workflow.softwareExceptionDueAt ? ` · Due ${formatDateTime(ticketDetail.workflow.softwareExceptionDueAt)}` : ""}</p>}
                    {ticketDetail.workflow.softwareRiskAcceptanceReason && <p>Risk Accepted: {ticketDetail.workflow.softwareRiskAcceptanceReason}</p>}
                  </CardContent></Card>
                  <Card><CardHeader><CardTitle className="text-base">Accounts Disposition</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
                    <p>Status: <span className="font-medium capitalize">{ticketDetail.workflow.accountsStatus?.replaceAll("_", " ") || "Not Set"}</span></p>
                    {ticketDetail.workflow.accountsReason && <p>Reason: {ticketDetail.workflow.accountsReason}</p>}
                    {Object.entries(ticketDetail.workflow.accountsChecklist ?? {}).map(([key, value]) => (
                      <p key={key}>{key.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)}: {value.replaceAll("_", " ")}</p>
                    ))}
                  </CardContent></Card>
                  <Card><CardHeader><CardTitle className="text-base">Ticket Stage History</CardTitle></CardHeader><CardContent className="space-y-3">
                    {ticketDetail.events.map((event) => <div key={event.id} className="border-l-2 pl-3 text-sm"><p>{event.description}</p><p className="text-xs text-muted-foreground">{formatDateTime(event.createdAt)}{event.toStage ? ` · ${stageLabels[event.toStage as Stage] ?? event.toStage}` : ""}</p></div>)}
                  </CardContent></Card>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={reverseConversionOpen} onOpenChange={setReverseConversionOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Reverse Field-Work Conversion</DialogTitle>
            <DialogDescription>Record why this ticket is returning to the standard ticket queue and choose its department. A scheduled visit will be cancelled and retained in history.</DialogDescription>
          </DialogHeader>
          <form onSubmit={reverseFieldWorkConversion} className="space-y-4">
            <div className="space-y-1"><Label>Destination Department</Label><Select value={reverseConversionDepartment} onValueChange={setReverseConversionDepartment}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{[
              ["technical_support", "Technical Support"],
              ["software_support", "Software Support"],
              ["scheduling", "Scheduling"],
              ["administrators", "Administrators"],
              ["sales", "Sales"],
              ["accounts", "Accounts"],
            ].map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1"><Label>Reversal Reason *</Label><Textarea required value={reverseConversionReason} onChange={(event) => setReverseConversionReason(event.target.value)} /></div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setReverseConversionOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving || !reverseConversionReason.trim()}>{saving ? "Saving…" : "Reverse Conversion"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={cardDetail !== null} onOpenChange={(open) => !open && setCardDetail(null)}>
        <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
          {cardDetail && (
            <>
              <DialogHeader>
                <DialogTitle>JC-{String(cardDetail.cardNumber).padStart(3, "0")} · TKT-{cardDetail.ticketId}</DialogTitle>
                <DialogDescription>{cardDetail.ticket?.organizationName || cardDetail.ticket?.subject} · {cardDetail.ticket?.contactName || "Contact"} · {cardDetail.ticket?.siteName || cardDetail.ticket?.siteAddress || "Site not specified"}</DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 sm:grid-cols-2">
                {([
                  ["Reg / Fleet", cardDetail.reg || cardDetail.fleetNum],
                  ["Device ID", cardDetail.deviceId],
                  ["Device Type", cardDetail.deviceType],
                  ["Device Cell", cardDetail.deviceCell],
                  ["Tracker IMEI", cardDetail.trackingImei],
                  ["Tracker Type", cardDetail.trackingType],
                  ["Tracker Cell", cardDetail.trackingCellNum],
                  ["Vehicle", [cardDetail.make, cardDetail.model, cardDetail.colour].filter(Boolean).join(" ")],
                  ["VESA", cardDetail.vesa],
                  ["Assigned Technician", cardDetail.fieldAgent?.name],
                  ["Scheduled", cardDetail.scheduledAt ? formatDateTime(cardDetail.scheduledAt) : "Awaiting Scheduling"],
                ] as const).map(([label, value]) => <div key={label} className="rounded-md border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="font-medium">{value || "—"}</p></div>)}
              </div>
              {isManager && (
                <div className="space-y-3">
                  {!editJobCardOpen ? (
                    <Button type="button" variant="outline" onClick={() => setEditJobCardOpen(true)}>
                      Edit Job Card details
                    </Button>
                  ) : editJobCardForm ? (
                    <form onSubmit={saveJobCardDetails} className="space-y-4 rounded-md border p-4">
                      <h3 className="font-semibold">Edit Job Card Details</h3>
                      <div className="space-y-1">
                        <Label>Ticket template</Label>
                        <Select
                          value={selectedJobCardTemplateId}
                          onValueChange={selectJobCardTemplate}
                          disabled={templatesQuery.isLoading || templatesQuery.isError || saving}
                        >
                          <SelectTrigger><SelectValue placeholder={templatesQuery.isLoading ? "Loading templates..." : "Select template"} /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">No template</SelectItem>
                            {ticketTemplates.filter((template) => template.isActive).map((template) => (
                              <SelectItem key={template.id} value={String(template.id)}>{template.name}</SelectItem>
                            ))}
                            {ticketTemplates.filter((template) =>
                              !template.isActive && String(template.id) === selectedJobCardTemplateId
                            ).map((template) => (
                              <SelectItem key={template.id} value={String(template.id)}>{template.name} (inactive)</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {templatesQuery.isError && (
                          <div className="text-xs text-destructive">
                            Templates could not be loaded.{" "}
                            <Button type="button" variant="link" size="sm" className="h-auto px-0 text-xs" onClick={() => void templatesQuery.refetch()}>
                              Retry
                            </Button>
                          </div>
                        )}
                      </div>
                      {cardTemplate && cardTemplateFields.length > 0 && (
                        <section className="space-y-3 rounded-md border bg-muted/20 p-3">
                          <div>
                            <h4 className="text-sm font-medium">{cardTemplate.name} template fields</h4>
                            <p className="text-xs text-muted-foreground">Only fields from the template linked to this ticket are shown.</p>
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2">
                            {cardTemplateFields.map((field) => {
                              const jobCardField = jobCardFieldForTemplateField(field.key);
                              const value = jobCardField
                                ? editJobCardForm[jobCardField]
                                : templateFieldValues[field.key] ?? savedTemplateValue(cardDetail.ticket?.templateData ?? [], field);
                              const isDeviceType = field.key === "deviceType" || field.key === "trackingType";
                              const deviceOptions = field.key === "trackingType" ? trackingDeviceTypes : cameraDeviceTypes;
                              const fieldOptions = value && isDeviceType && !deviceOptions.some((option) => option.name === value)
                                ? [{ id: -1, name: value }, ...deviceOptions]
                                : deviceOptions;
                              const onChange = (nextValue: string) => {
                                setTemplateFieldValues((current) => ({ ...current, [field.key]: nextValue }));
                                if (jobCardField) {
                                  setEditJobCardForm((current) => current && ({ ...current, [jobCardField]: nextValue }));
                                }
                              };
                              return (
                                <div key={field.key} className="space-y-1">
                                  <Label>{field.label}{isRequiredTemplateField(field) ? " *" : ""}</Label>
                                  {field.key === "channel" ? (
                                    <Select
                                      value={value}
                                      onValueChange={onChange}
                                    >
                                      <SelectTrigger><SelectValue placeholder="Select channel" /></SelectTrigger>
                                      <SelectContent>
                                        {Array.from({ length: 8 }, (_, index) => `Channel ${index + 1}`).map((channel) => (
                                          <SelectItem key={channel} value={channel}>{channel}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  ) : isDeviceType ? (
                                    <Select value={value || "none"} onValueChange={(nextValue) => onChange(nextValue === "none" ? "" : nextValue)}>
                                      <SelectTrigger><SelectValue placeholder={field.key === "trackingType" ? "Select tracking device" : "Select camera device"} /></SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="none">No device selected</SelectItem>
                                        {fieldOptions.map((option) => <SelectItem key={option.id} value={option.name}>{option.name}</SelectItem>)}
                                      </SelectContent>
                                    </Select>
                                  ) : (
                                    <Input
                                      type={field.type === "number" ? "number" : field.type === "phone" ? "tel" : "text"}
                                      value={value}
                                      onChange={(event) => onChange(event.target.value)}
                                    />
                                  )}
                                </div>
                              );
                            })}
                          </div>
                          {deviceTypesError && <p className="text-xs text-destructive">{deviceTypesError} <Button type="button" variant="link" size="sm" className="h-auto px-0 text-xs" onClick={() => setDeviceTypesRetry((retry) => retry + 1)}>Retry</Button></p>}
                        </section>
                      )}
                      {cardDetail.ticket?.ticketTemplateId != null && !cardTemplate && (
                        <p className="text-sm text-muted-foreground">
                          {templatesQuery.isError ? "The linked template could not be loaded." : "Loading fields from the linked ticket template…"}
                        </p>
                      )}
                      {["awaiting_scheduling", "scheduled"].includes(cardDetail.status) ? (
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="space-y-1">
                            <Label>Technician</Label>
                            <Select value={editJobCardForm.fieldAgentId || "unassigned"} onValueChange={(fieldAgentId) => setEditJobCardForm((current) => current && ({ ...current, fieldAgentId: fieldAgentId === "unassigned" ? "" : fieldAgentId }))}>
                              <SelectTrigger><SelectValue placeholder="Select Technician" /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="unassigned">Unassigned</SelectItem>
                                {technicians.map((technician) => <SelectItem key={technician.id} value={String(technician.id)}>{technician.name}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1"><Label>Scheduled date</Label><Input type="datetime-local" value={editJobCardForm.scheduledAt} onChange={(event) => setEditJobCardForm((current) => current && ({ ...current, scheduledAt: event.target.value }))} /></div>
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">Technician and schedule are locked after the Technician starts the Job Card.</p>
                      )}
                      <div className="grid gap-3 sm:grid-cols-2">
                        {!cardTemplate && ([
                          ["fleetNum", "Fleet Number"],
                          ["reg", "Registration"],
                          ["deviceId", "Device ID"],
                          ["deviceType", "Device Type"],
                          ["deviceCell", "Device Cell"],
                          ["trackingImei", "Tracker IMEI"],
                          ["trackingType", "Tracker Type"],
                          ["trackingCellNum", "Tracker Cell"],
                          ["make", "Vehicle Make"],
                          ["model", "Vehicle Model"],
                          ["colour", "Vehicle Colour"],
                          ["vesa", "VESA"],
                          ["hours", "Hours"],
                        ] as const).map(([key, label]) => (
                          <div key={key} className="space-y-1">
                            <Label>{label}</Label>
                            <Input value={editJobCardForm[key]} onChange={(event) => setEditJobCardForm((current) => current && ({ ...current, [key]: event.target.value }))} />
                          </div>
                        ))}
                        <div className="space-y-1 sm:col-span-2">
                          <Label>Install notes</Label>
                          <Textarea value={editJobCardForm.installNotes} onChange={(event) => setEditJobCardForm((current) => current && ({ ...current, installNotes: event.target.value }))} />
                        </div>
                        <div className="space-y-1 sm:col-span-2">
                          <Label>Failure reason</Label>
                          <Textarea value={editJobCardForm.failureReason} onChange={(event) => setEditJobCardForm((current) => current && ({ ...current, failureReason: event.target.value }))} />
                        </div>
                        <div className="space-y-1 sm:col-span-2">
                          <Label>Rework reason</Label>
                          <Textarea value={editJobCardForm.reworkReason} onChange={(event) => setEditJobCardForm((current) => current && ({ ...current, reworkReason: event.target.value }))} />
                        </div>
                      </div>
                      <div className="flex justify-end gap-2">
                        <Button type="button" variant="outline" onClick={() => setEditJobCardOpen(false)}>Cancel</Button>
                        <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save details"}</Button>
                      </div>
                    </form>
                  ) : null}
                </div>
              )}
              {(cardDetail.ticket?.description || cardTemplateFields.length > 0 || cardDetail.ticket?.templateData?.length) && (
                <Card><CardHeader><CardTitle className="text-base">Parent Ticket Request</CardTitle></CardHeader><CardContent className="space-y-3">
                  {cardDetail.ticket?.description && <p className="whitespace-pre-wrap text-sm">{cardDetail.ticket.description}</p>}
                  {cardTemplate && <p className="text-xs text-muted-foreground">Template: {cardTemplate.name}</p>}
                  {!editJobCardOpen && cardTemplateFields.length ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {cardTemplateFields.map((field) => (
                        <div key={field.key} className="rounded-md border p-2 text-sm">
                          <p className="text-xs text-muted-foreground">{field.label}</p>
                          <p>{savedTemplateValue(cardDetail.ticket?.templateData ?? [], field) || "—"}</p>
                        </div>
                      ))}
                    </div>
                  ) : !cardTemplate && cardDetail.ticket?.templateData?.length ? (
                    <p className="text-xs text-muted-foreground">Saved template fields are available, but no matching template is linked. Select a template in the parent ticket to edit them.</p>
                  ) : null}
                </CardContent></Card>
              )}
              {cardDetail.reworkReason && <p className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-sm">Rework requested: {cardDetail.reworkReason}</p>}
              {cardDetail.failureReason && <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">Visit failed: {cardDetail.failureReason}</p>}

              {mode === "technician" && cardDetail.status === "scheduled" && <Button type="button" disabled={saving} onClick={() => void startJobCard()}><Wrench className="mr-2 h-4 w-4" />Start Site Visit</Button>}

              {mode === "technician" && cardDetail.status === "in_hardware" && (
                <div className="space-y-4 rounded-md border p-4">
                  <h3 className="font-semibold">Complete Site Visit</h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1"><Label>Hours *</Label><Input type="number" min="0.01" step="0.01" value={jobHours} onChange={(event) => setJobHours(event.target.value)} /></div>
                    <div className="flex items-end gap-2 pb-2"><input id="no-stock-used" type="checkbox" checked={noStockUsed} onChange={(event) => setNoStockUsed(event.target.checked)} /><Label htmlFor="no-stock-used">No stock used</Label></div>
                  </div>
                  <div className="space-y-1"><Label>Install notes *</Label><Textarea value={jobNotes} onChange={(event) => setJobNotes(event.target.value)} /></div>
                  <div className="space-y-2">
                    <Label>Visit photos (optional)</Label>
                    <Input type="file" accept="image/*" multiple disabled={isUploading || saving} onChange={(event) => {
                      const files = Array.from(event.currentTarget.files ?? []);
                      event.currentTarget.value = "";
                      for (const file of files) void uploadJobPhoto(file);
                    }} />
                    {jobPhotos.map((photo) => <div key={photo.objectPath} className="flex items-center justify-between gap-2 text-sm"><span className="truncate">{photo.name}</span><Button type="button" size="sm" variant="ghost" onClick={() => setJobPhotos((current) => current.filter((entry) => entry.objectPath !== photo.objectPath))}>Remove</Button></div>)}
                  </div>
                  {!noStockUsed && (
                    <div className="space-y-2">
                      <Label>Stock used</Label>
                      {usedStock.map((line, index) => (
                        <div key={index} className="grid gap-2 sm:grid-cols-[1fr_120px_auto]">
                          <Select value={line.stockItemId} onValueChange={(value) => setStockLine(index, "stockItemId", value)}>
                            <SelectTrigger><SelectValue placeholder="Select item from your stock" /></SelectTrigger>
                            <SelectContent>{(cardDetail.inventory ?? []).filter((item) => item.quantityOnHand > 0).map((item) => <SelectItem key={item.stockItemId} value={String(item.stockItemId)}>{item.name} · {item.quantityOnHand} {item.unit}</SelectItem>)}</SelectContent>
                          </Select>
                          <Input type="number" min={1} step={1} value={line.quantity} onChange={(event) => setStockLine(index, "quantity", event.target.value)} aria-label="Quantity used" />
                          <Button type="button" variant="outline" onClick={() => setUsedStock((current) => current.filter((_, lineIndex) => lineIndex !== index))} disabled={usedStock.length === 1}>Remove</Button>
                        </div>
                      ))}
                      <Button type="button" size="sm" variant="outline" onClick={() => setUsedStock((current) => [...current, { stockItemId: "", quantity: "1" }])}>Add stock item</Button>
                      {!cardDetail.inventory?.some((item) => item.quantityOnHand > 0) && <p className="text-xs text-muted-foreground">No allocated stock is currently available. Select “No stock used” if no parts were consumed.</p>}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" disabled={saving || isUploading || !jobHours || !jobNotes.trim() || (!noStockUsed && usedStock.some((line) => !line.stockItemId || Number(line.quantity) < 1))} onClick={() => void completeJobCard()}>{saving ? "Saving…" : "Complete Hardware Work"}</Button>
                    <Button type="button" variant="destructive" disabled={saving || isUploading || !failureReason.trim()} onClick={() => void failJobCard()}>Failed / Client Unavailable</Button>
                  </div>
                  <div className="space-y-1"><Label>Reason if visit cannot be completed</Label><Textarea value={failureReason} onChange={(event) => setFailureReason(event.target.value)} placeholder="Client not on site / refused to sign / no access" /></div>
                </div>
              )}

              {mode === "technician" && cardDetail.status === "hardware_complete" && (
                <div className="space-y-3 rounded-md border p-4">
                  <h3 className="font-semibold">Client Signature</h3>
                  <p className="text-sm text-muted-foreground">Ask the client to sign below. The signature image and timestamp will be saved to this Job Card.</p>
                  <canvas
                    ref={signatureCanvas}
                    width={720}
                    height={240}
                    className="h-48 w-full touch-none rounded-md border bg-white"
                    onPointerDown={signaturePointerDown}
                    onPointerMove={signaturePointerMove}
                    onPointerUp={() => setIsDrawing(false)}
                    onPointerCancel={() => setIsDrawing(false)}
                  />
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" onClick={() => {
                      const context = signatureCanvas.current?.getContext("2d");
                      if (context && signatureCanvas.current) context.clearRect(0, 0, signatureCanvas.current.width, signatureCanvas.current.height);
                    }}>Clear</Button>
                    <Button type="button" disabled={saving || isUploading} onClick={() => void saveSignature()}>{saving || isUploading ? "Saving signature…" : "Save Sign-off"}</Button>
                  </div>
                </div>
              )}

              {(cardDetail.status === "hardware_complete" || cardDetail.status === "client_signed_off") && (
                <Card><CardHeader><CardTitle className="text-base">Visit Completion</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
                  <p>Hours: {cardDetail.hours ?? "—"}</p>
                  <p className="whitespace-pre-wrap">{cardDetail.installNotes || "No install notes."}</p>
                  {cardDetail.usages?.map((usage) => <p key={usage.id}>{usage.quantity} {usage.unit} · {usage.name} {usage.deductedAt ? "· deducted" : ""}</p>)}
                  {cardDetail.signatures?.map((signature) => <p key={signature.id}>Client signature captured · {formatDateTime(signature.signedAt)}</p>)}
                </CardContent></Card>
              )}

              {cardDetail.events?.length ? <Card><CardHeader><CardTitle className="text-base">JC Activity</CardTitle></CardHeader><CardContent className="space-y-2">
                {cardDetail.events.map((event) => <div key={event.id} className="border-l-2 pl-3 text-sm"><p>{event.description}</p><p className="text-xs text-muted-foreground">{formatDateTime(event.createdAt)}</p></div>)}
              </CardContent></Card> : null}

              {isManager && cardDetail.status === "client_signed_off" && (
                <div className="space-y-2 rounded-md border border-destructive/30 p-4">
                  <h3 className="font-semibold">Request Follow-up Visit</h3>
                  <p className="text-sm text-muted-foreground">The signed-off visit remains as history. Scheduling will create a separate Job Card for any follow-up.</p>
                  <Textarea value={unlockReason} onChange={(event) => setUnlockReason(event.target.value)} placeholder="Reason for follow-up" />
                  <Button type="button" variant="outline" disabled={saving || !unlockReason.trim()} onClick={() => void unlockJobCard()}>Request New Follow-up Visit</Button>
                </div>
              )}
              <DialogFooter><Button type="button" variant="outline" onClick={closeDetails}>Done</Button></DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
