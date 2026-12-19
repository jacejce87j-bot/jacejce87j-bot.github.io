import { useEffect, useRef, useState, type PointerEvent } from "react";
import { AppLayout } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { getApiUrl, getAuthHeaders } from "@/lib/api";
import { useSupportUser } from "@/hooks/use-support-user";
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
import { formatDateTime } from "@/lib/utils";
import { CalendarClock, ClipboardList, Loader2, Plus, RefreshCw, Wrench } from "lucide-react";

type Stage = "open" | "assigned" | "in_hardware" | "in_software" | "ready_to_close" | "closed";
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
  source: "service" | "ticket_assignment";
  subject: string;
  organizationName: string | null;
  contactName: string | null;
  priority: string;
  serviceType: string;
  stage: Stage;
  softwareStatus: string;
  updatedAt: string;
  lastJobCard: { id: number; cardNumber: number; status: string; scheduledAt: string | null } | null;
};
type TicketDetail = {
  ticket: {
    id: number;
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
  };
  workflow: {
    source: "service" | "ticket_assignment";
    serviceType: string;
    stage: Stage;
    softwareStatus: string;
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
  open: "Open",
  assigned: "Assigned",
  in_hardware: "In Hardware",
  in_software: "In Software",
  ready_to_close: "Ready to Close",
  closed: "Closed",
};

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
  const isAdmin = user?.role === "admin";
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
  const [technicianCards, setTechnicianCards] = useState<JobCard[]>([]);
  const [technicianName, setTechnicianName] = useState("");
  const [technicians, setTechnicians] = useState<Technician[]>([]);
  const [loading, setLoading] = useState(true);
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
  const [softwareResult, setSoftwareResult] = useState<"done" | "not_updating">("done");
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

  const loadQueue = async () => {
    setLoading(true);
    setError("");
    try {
      const payload = await apiRequest<{
        mode: "manager" | "technician";
        data: ServiceRow[] | JobCard[];
        technician?: { name: string };
      }>("/api/service-workflow");
      setMode(payload.mode);
      if (payload.mode === "manager") {
        setRows(payload.data as ServiceRow[]);
        setTechnicianCards([]);
        setTechnicianName("");
        const [techPayload] = await Promise.all([
          apiRequest<{ fieldAgents: Technician[] }>("/api/service-workflow/technicians"),
        ]);
        setTechnicians(techPayload.fieldAgents.filter((fieldAgent) => fieldAgent.userId));
      } else {
        setTechnicianCards(payload.data as JobCard[]);
        setTechnicianName(payload.technician?.name ?? "");
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load Service Tickets.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadQueue();
  }, []);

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
      setScheduleForm({
        fieldAgentId: "",
        scheduledAt: localDateTimeValue(),
        fleetNum: detail.ticket.fleetNum ?? "",
        reg: detail.ticket.reg ?? "",
        deviceId: detail.ticket.deviceId ?? "",
        deviceType: detail.ticket.deviceType ?? "",
        deviceCell: detail.ticket.deviceCellNo ?? "",
        trackingImei: detail.ticket.trackingImei ?? "",
        trackingType: detail.ticket.trackingType ?? "",
        trackingCellNum: detail.ticket.trackingCellNum ?? "",
        make: detail.ticket.make ?? "",
        model: detail.ticket.model ?? "",
        colour: detail.ticket.colour ?? "",
        vesa: "",
      });
      setResolutionNote(detail.workflow.resolutionNote ?? "");
      setSoftwareResult("done");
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
    if (ticketId && isManager) await openTicket(ticketId);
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
      const editableAssignment = ["awaiting_scheduling", "assigned"].includes(cardDetail.status);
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
      const body = softwareResult === "done"
        ? {
          result: "done",
          platform: softwareForm.platform,
          notes: softwareForm.notes,
          vin: softwareForm.vin,
          engine: softwareForm.engine,
          odo: softwareForm.odo,
          cameraChannels: softwareForm.cameraChannels,
        }
        : { result: "not_updating", reason: softwareForm.reason, notes: softwareForm.notes };
      await apiRequest(`/api/service-workflow/${ticketDetail.ticket.id}/software`, "POST", body);
      setNotice(softwareResult === "done" ? "Software marked Done; Ticket is ready to close." : "Rework Job Card sent to Scheduling.");
      await refreshAfterAction(ticketDetail.ticket.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save the Software result.");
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
      setNotice("Hardware work completed. Collect the client signature to solve this Job Card.");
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
      setNotice("Client sign-off recorded. The solved Job Card is locked.");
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
      setNotice("Job Card unlocked. Previous signature records remain in its history.");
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
              {mode === "technician" ? `Your Job Card queue${technicianName ? ` · ${technicianName}` : ""}` : "Schedule Job Cards, manage Software, and close completed service Tickets."}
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

        {loading ? (
          <div className="flex items-center gap-2 py-12 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading service work…</div>
        ) : mode === "manager" ? (
          <Card>
            <CardHeader><CardTitle>Service Ticket queue</CardTitle></CardHeader>
            <CardContent>
              {rows.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-sm">
                    <thead><tr className="border-b text-left text-muted-foreground">
                      <th className="p-2">Ticket</th><th className="p-2">Organisation / Contact</th><th className="p-2">Type</th><th className="p-2">Stage</th><th className="p-2">Latest JC</th><th className="p-2">Updated</th>
                    </tr></thead>
                    <tbody>{rows.map((row) => (
                      <tr key={row.ticketId} className="cursor-pointer border-b last:border-0 hover:bg-muted/40" onClick={() => void openTicket(row.ticketId)}>
                        <td className="p-2 font-medium">
                          {row.subject}
                          {row.source === "ticket_assignment" && <span className="ml-2 text-xs font-normal text-muted-foreground">Standard ticket</span>}
                        </td>
                        <td className="p-2">{row.organizationName || "—"}<span className="block text-xs text-muted-foreground">{row.contactName || "—"}</span></td>
                        <td className="p-2">{serviceTypeOptions.find(([value]) => value === row.serviceType)?.[1] ?? row.serviceType}</td>
                        <td className="p-2"><span className="rounded-full bg-muted px-2 py-1 text-xs">{stageLabels[row.stage] ?? row.stage}</span></td>
                        <td className="p-2">{row.lastJobCard ? `JC-${String(row.lastJobCard.cardNumber).padStart(3, "0")} · ${row.lastJobCard.status.replaceAll("_", " ")}` : "No JC"}</td>
                        <td className="p-2 text-muted-foreground">{formatDateTime(row.updatedAt)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              ) : <p className="py-8 text-center text-sm text-muted-foreground">No Service Tickets yet.</p>}
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {technicianCards.map((card) => (
              <Card key={card.id} className="cursor-pointer transition-colors hover:bg-muted/30" onClick={() => void openJobCard(card.id)}>
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center justify-between text-base">
                    <span>JC-{String(card.cardNumber).padStart(3, "0")} · TKT-{card.ticketId}</span>
                    <span className="text-xs font-normal capitalize text-muted-foreground">{card.status.replaceAll("_", " ")}</span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <p className="font-medium">{card.ticket?.organizationName || card.ticket?.subject || "Service visit"}</p>
                  <p className="text-muted-foreground">{card.ticket?.contactName || "Contact not available"} · {card.ticket?.siteName || card.ticket?.siteAddress || "Site not specified"}</p>
                  <p>Reg {card.reg} · Device {card.deviceId}</p>
                  <p className="flex items-center gap-2 text-muted-foreground"><CalendarClock className="h-4 w-4" />{card.scheduledAt ? formatDateTime(card.scheduledAt) : "Not scheduled"}</p>
                  <Button type="button" size="sm" variant="outline" onClick={(event) => { event.stopPropagation(); void openJobCard(card.id); }}>
                    Open Job Card
                  </Button>
                </CardContent>
              </Card>
            ))}
            {!technicianCards.length && <Card className="md:col-span-2 xl:col-span-3"><CardContent className="py-10 text-center text-sm text-muted-foreground">No Job Cards are assigned to your queue.</CardContent></Card>}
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
              <h3 className="mb-2 text-sm font-medium">Optional details at initial capture</h3>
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
              <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
                <div className="space-y-4">
                  <Card><CardHeader><CardTitle className="text-base">Customer request</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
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
                    {["open", "assigned"].includes(ticketDetail.workflow.stage) && (
                      <form onSubmit={scheduleJobCard} className="space-y-3 rounded-md border bg-muted/20 p-4">
                        <h3 className="font-medium">Create and assign next Job Card</h3>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="space-y-1"><Label>Technician *</Label><Select value={scheduleForm.fieldAgentId} onValueChange={(fieldAgentId) => setScheduleForm((current) => ({ ...current, fieldAgentId }))}><SelectTrigger><SelectValue placeholder="Select linked Technician" /></SelectTrigger><SelectContent>{technicians.map((technician) => <SelectItem key={technician.id} value={String(technician.id)}>{technician.name}</SelectItem>)}</SelectContent></Select></div>
                          <div className="space-y-1"><Label>Scheduled date *</Label><Input type="datetime-local" required value={scheduleForm.scheduledAt} onChange={(event) => setScheduleForm((current) => ({ ...current, scheduledAt: event.target.value }))} /></div>
                          {([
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
                            ["vesa", "VESA (required for installs)"],
                          ] as const).map(([key, label]) => (
                              <div key={key} className="space-y-1"><Label>{label}</Label><Input required={["deviceId", "deviceType", "deviceCell", "make", "model", "colour"].includes(key)} value={scheduleForm[key]} onChange={(event) => setScheduleForm((current) => ({ ...current, [key]: event.target.value }))} /></div>
                          ))}
                        </div>
                          <p className="text-xs text-muted-foreground">Enter at least one of Registration or Fleet Number. VESA is required for New Install and Additional Unit.</p>
                          <Button type="submit" disabled={saving || !scheduleForm.fieldAgentId || (!scheduleForm.reg.trim() && !scheduleForm.fleetNum.trim())}><CalendarClock className="mr-2 h-4 w-4" />{saving ? "Scheduling…" : "Create Job Card"}</Button>
                      </form>
                    )}
                  </CardContent></Card>
                  {ticketDetail.workflow.stage === "in_software" && (
                    <Card><CardHeader><CardTitle className="text-base">Software stage</CardTitle></CardHeader><CardContent>
                      <form onSubmit={submitSoftwareResult} className="space-y-3">
                        <div className="space-y-1"><Label>Software result</Label><Select value={softwareResult} onValueChange={(value) => setSoftwareResult(value as "done" | "not_updating")}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="done">Unit added and updating</SelectItem><SelectItem value="not_updating">Not updating / issue reported</SelectItem></SelectContent></Select></div>
                        {softwareResult === "done" ? (
                          <>
                            <div className="space-y-1"><Label>Platform added to *</Label><Select value={softwareForm.platform} onValueChange={(platform) => setSoftwareForm((current) => ({ ...current, platform }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="pilot">Pilot</SelectItem><SelectItem value="cms">CMS</SelectItem><SelectItem value="pilot_cms">Pilot + CMS</SelectItem></SelectContent></Select></div>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div className="space-y-1"><Label>VIN</Label><Input value={softwareForm.vin} onChange={(event) => setSoftwareForm((current) => ({ ...current, vin: event.target.value }))} /></div>
                              <div className="space-y-1"><Label>Engine Number</Label><Input value={softwareForm.engine} onChange={(event) => setSoftwareForm((current) => ({ ...current, engine: event.target.value }))} /></div>
                              <div className="space-y-1"><Label>Odometer</Label><Input value={softwareForm.odo} onChange={(event) => setSoftwareForm((current) => ({ ...current, odo: event.target.value }))} /></div>
                              <div className="space-y-1"><Label>Camera Channels</Label><Input value={softwareForm.cameraChannels} onChange={(event) => setSoftwareForm((current) => ({ ...current, cameraChannels: event.target.value }))} /></div>
                            </div>
                          </>
                        ) : <div className="space-y-1"><Label>Rework reason *</Label><Textarea required value={softwareForm.reason} onChange={(event) => setSoftwareForm((current) => ({ ...current, reason: event.target.value }))} placeholder="e.g. No telemetry — check wiring" /></div>}
                        <div className="space-y-1"><Label>Software notes</Label><Textarea value={softwareForm.notes} onChange={(event) => setSoftwareForm((current) => ({ ...current, notes: event.target.value }))} /></div>
                        <p className="text-xs text-muted-foreground">Confirm the unit and Organisation link in Pilot/CMS before recording Done. Use the platform’s existing sensor template for the Device Type; platform updates are performed outside this app.</p>
                        <Button type="submit" disabled={saving}>{saving ? "Saving…" : softwareResult === "done" ? "Confirm Software Done" : "Request Rework JC"}</Button>
                      </form>
                    </CardContent></Card>
                  )}
                  {ticketDetail.workflow.stage === "ready_to_close" && (
                    <Card><CardHeader><CardTitle className="text-base">Close Ticket</CardTitle></CardHeader><CardContent>
                      <form onSubmit={closeServiceTicket} className="space-y-3">
                        <div className="space-y-1"><Label>Resolution note *</Label><Textarea required value={resolutionNote} onChange={(event) => setResolutionNote(event.target.value)} /></div>
                        <p className="text-xs text-muted-foreground">Closure is allowed only after a signed-off solved JC, Software Done, and unit updating confirmation.</p>
                        <Button type="submit" disabled={saving || !resolutionNote.trim()}>{saving ? "Closing…" : "Close Ticket"}</Button>
                      </form>
                    </CardContent></Card>
                  )}
                </div>
                <div className="space-y-4">
                  <Card><CardHeader><CardTitle className="text-base">Software record</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
                    <p>Status: <span className="font-medium capitalize">{ticketDetail.workflow.softwareStatus.replaceAll("_", " ")}</span></p>
                    <p>Platform: {ticketDetail.workflow.softwarePlatform?.replace("_", " + ") || "—"}</p>
                    <p>Unit updating: {ticketDetail.workflow.unitUpdating === true ? "Yes" : ticketDetail.workflow.unitUpdating === false ? "No" : "Not confirmed"}</p>
                    {ticketDetail.workflow.softwareUpdatedAt && <p>Updated: {formatDateTime(ticketDetail.workflow.softwareUpdatedAt)}</p>}
                    <p>VIN: {ticketDetail.workflow.softwareVin || "—"} · Engine: {ticketDetail.workflow.softwareEngineNo || "—"}</p>
                    <p>Odometer: {ticketDetail.workflow.softwareOdo || "—"} · Camera channels: {ticketDetail.workflow.softwareCameraChannels || "—"}</p>
                    {ticketDetail.workflow.softwareNotes && <p className="whitespace-pre-wrap text-muted-foreground">{ticketDetail.workflow.softwareNotes}</p>}
                  </CardContent></Card>
                  <Card><CardHeader><CardTitle className="text-base">Ticket stage history</CardTitle></CardHeader><CardContent className="space-y-3">
                    {ticketDetail.events.map((event) => <div key={event.id} className="border-l-2 pl-3 text-sm"><p>{event.description}</p><p className="text-xs text-muted-foreground">{formatDateTime(event.createdAt)}{event.toStage ? ` · ${stageLabels[event.toStage as Stage] ?? event.toStage}` : ""}</p></div>)}
                  </CardContent></Card>
                </div>
              </div>
            </>
          )}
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
                      <h3 className="font-semibold">Edit Job Card details</h3>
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
                      {["awaiting_scheduling", "assigned"].includes(cardDetail.status) ? (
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
                <Card><CardHeader><CardTitle className="text-base">Parent ticket request</CardTitle></CardHeader><CardContent className="space-y-3">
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

              {mode === "technician" && cardDetail.status === "assigned" && <Button type="button" disabled={saving} onClick={() => void startJobCard()}><Wrench className="mr-2 h-4 w-4" />Start Job Card</Button>}

              {mode === "technician" && cardDetail.status === "in_progress" && (
                <div className="space-y-4 rounded-md border p-4">
                  <h3 className="font-semibold">Complete site visit</h3>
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
                    <Button type="button" disabled={saving || isUploading || !jobHours || !jobNotes.trim() || (!noStockUsed && usedStock.some((line) => !line.stockItemId || Number(line.quantity) < 1))} onClick={() => void completeJobCard()}>{saving ? "Saving…" : "Complete JC & Get Signature"}</Button>
                    <Button type="button" variant="destructive" disabled={saving || isUploading || !failureReason.trim()} onClick={() => void failJobCard()}>Failed / Client Unavailable</Button>
                  </div>
                  <div className="space-y-1"><Label>Reason if visit cannot be completed</Label><Textarea value={failureReason} onChange={(event) => setFailureReason(event.target.value)} placeholder="Client not on site / refused to sign / no access" /></div>
                </div>
              )}

              {mode === "technician" && cardDetail.status === "completed" && (
                <div className="space-y-3 rounded-md border p-4">
                  <h3 className="font-semibold">Client signature</h3>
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

              {(cardDetail.status === "completed" || cardDetail.status === "solved") && (
                <Card><CardHeader><CardTitle className="text-base">Visit completion</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
                  <p>Hours: {cardDetail.hours ?? "—"}</p>
                  <p className="whitespace-pre-wrap">{cardDetail.installNotes || "No install notes."}</p>
                  {cardDetail.usages?.map((usage) => <p key={usage.id}>{usage.quantity} {usage.unit} · {usage.name} {usage.deductedAt ? "· deducted" : ""}</p>)}
                  {cardDetail.signatures?.map((signature) => <p key={signature.id}>Client signature captured · {formatDateTime(signature.signedAt)}</p>)}
                </CardContent></Card>
              )}

              {cardDetail.events?.length ? <Card><CardHeader><CardTitle className="text-base">JC activity</CardTitle></CardHeader><CardContent className="space-y-2">
                {cardDetail.events.map((event) => <div key={event.id} className="border-l-2 pl-3 text-sm"><p>{event.description}</p><p className="text-xs text-muted-foreground">{formatDateTime(event.createdAt)}</p></div>)}
              </CardContent></Card> : null}

              {isAdmin && cardDetail.status === "solved" && (
                <div className="space-y-2 rounded-md border border-destructive/30 p-4">
                  <h3 className="font-semibold">Admin unlock</h3>
                  <p className="text-sm text-muted-foreground">Unlocking returns this Job Card to Scheduling for reassignment and a new site visit. Existing signatures remain in history.</p>
                  <Textarea value={unlockReason} onChange={(event) => setUnlockReason(event.target.value)} placeholder="Reason for unlocking" />
                  <Button type="button" variant="destructive" disabled={saving || !unlockReason.trim()} onClick={() => void unlockJobCard()}>Unlock Job Card</Button>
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
