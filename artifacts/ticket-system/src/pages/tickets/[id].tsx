import { getApiUrl, getAuthHeaders } from "@/lib/api";
import { useEffect, useState } from "react";
import { useRoute, useLocation, Link } from "wouter";
import { AppLayout } from "@/components/layout";
import { 
  useGetTicket, 
  getGetTicketQueryKey,
  useUpdateTicket,
  useListTicketComments,
  getListTicketCommentsQueryKey,
  useCreateTicketComment,
  getListTicketsQueryKey,
  useListAgents,
  useListContacts,
  useListTicketTemplates,
  type SupportDepartment,
  type TicketAttachment,
  type TicketTemplate,
  type TicketTemplateField,
} from "@workspace/api-client-react";
import { useUpload } from "@workspace/object-storage-web";
import { TicketStatus, TicketPriority } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDateTime, formatRelativeTime, getInitials } from "@/lib/utils";
import { ArrowLeft, Clock, Send, CheckCircle2, Lock, Globe, GitMerge, ArrowRight, Paperclip, FileText, Download, BookOpen, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { MergeTicketDialog } from "@/components/merge-ticket-dialog";
import { getMentionCandidates, replaceLastMention } from "@/lib/mentions";
import { MacroSelector } from "@/components/macro-selector";
import { useSupportUser } from "@/hooks/use-support-user";

const departmentOptions = [
  ["technical_support", "Technical Support"],
  ["software_support", "Software Support"],
  ["scheduling", "Scheduling"],
  ["administrators", "Administrators"],
  ["sales", "Sales"],
  ["accounts", "Accounts"],
] as const;

type StockItem = { id: number; name: string; sku: string | null; unit: string; quantityOnHand: number };
type FieldAgent = {
  id: number;
  name: string;
  inventory: { stockItemId: number; quantityOnHand: number }[];
};
type TicketStockUsage = {
  id: number;
  stockItemId: number;
  stockItemName: string;
  unit: string;
  fieldAgentId: number | null;
  fieldAgentName: string | null;
  quantity: number;
  deductedAt: string | null;
};

function normalizeTemplateFieldKey(value: unknown) {
  const normalized = String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const aliases: Record<string, string> = {
    "reg no": "reg",
    "reg number": "reg",
    registration: "reg",
    "vehicle registration": "reg",
    "vesa num": "vesa",
    "vesa number": "vesa",
    "vesa no": "vesa",
    her: "hrs",
    hour: "hrs",
    hours: "hrs",
    hrs: "hrs",
    "installation hours": "hrs",
    "camera type": "deviceType",
    cameratype: "deviceType",
    "camera device type": "deviceType",
    "device type": "deviceType",
    devicetype: "deviceType",
    "tracking type": "trackingType",
    trackingtype: "trackingType",
    "tracking device type": "trackingType",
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

function getTemplateFields(template: TicketTemplate): TicketTemplateField[] {
  const sourceFields = template.fields?.length
    ? template.fields
    : template.description.split(/\r?\n/).map((line) => {
      const match = line.trim().match(/^([^:]+):\s*(.*)$/);
      return match
        ? { key: match[1].trim(), label: match[1].trim(), value: match[2].trim() }
        : { key: line.trim(), label: line.trim() };
    }).filter((field) => field.label);

  return sourceFields
    .map((field) => {
      const key = normalizeTemplateFieldKey(field.label || field.key);
      const normalizedKey = ["cameratype", "cameradevicetype", "devicetype"].includes(key.toLowerCase())
        ? "deviceType"
        : ["trackingtype", "trackingdevicetype"].includes(key.toLowerCase())
          ? "trackingType"
          : key;
      return {
        ...field,
        key: normalizedKey,
        label: normalizedKey === "channel" ? "Channel" : field.label || field.key || "Field",
      };
    })
    .filter((field, index, fields) =>
      field.key && fields.findIndex((candidate) => candidate.key === field.key) === index
    );
}

function extractTemplateValues(description: string, fields: TicketTemplateField[]) {
  const values: Record<string, string> = {};
  const remainingLines: string[] = [];

  for (const line of description.split(/\r?\n/)) {
    const match = line.match(/^\s*([^:]+):\s*(.*)$/);
    if (!match) {
      remainingLines.push(line);
      continue;
    }

    const label = normalizeTemplateFieldKey(match[1]);
    const field = fields.find((candidate) =>
      label === normalizeTemplateFieldKey(candidate.key)
      || label === normalizeTemplateFieldKey(candidate.label)
    );
    if (!field) {
      remainingLines.push(line);
      continue;
    }

    values[field.key] = match[2].trim();
  }

  return {
    values,
    description: remainingLines.join("\n").trim(),
  };
}

function renderTicketReferences(text: string) {
  return text.split(/(Ticket\s+#\d+|#\d+)/gi).map((part, index) => {
    const match = part.match(/^(?:Ticket\s+)?#(\d+)$/i);
    if (!match) return part;
    return (
      <Link
        key={`${match[1]}-${index}`}
        href={`/tickets/${match[1]}`}
        className="font-medium text-primary underline-offset-2 hover:underline"
      >
        {part}
      </Link>
    );
  });
}

function toLocalDateTimeInput(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function TicketDetail() {
  const [, params] = useRoute("/tickets/:id");
  const [, setLocation] = useLocation();
  const ticketId = params?.id ? parseInt(params.id) : 0;
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user } = useSupportUser();
  const [scheduledAtInput, setScheduledAtInput] = useState("");
  
  const { data: ticket, isLoading: isLoadingTicket } = useGetTicket(ticketId, {
    query: {
      enabled: !!ticketId,
      queryKey: getGetTicketQueryKey(ticketId)
    }
  });

  const { data: comments, isLoading: isLoadingComments } = useListTicketComments(ticketId, {
    query: {
      enabled: !!ticketId,
      queryKey: getListTicketCommentsQueryKey(ticketId)
    }
  });
  const contactsQuery = useListContacts({ limit: 200 });
  const contacts = Array.isArray(contactsQuery.data?.data) ? contactsQuery.data.data : [];
  const agentsQuery = useListAgents();
  const templatesQuery = useListTicketTemplates();
  const templates = templatesQuery.data ?? [];
  const activeTemplates = (templatesQuery.data ?? []).filter((template) => template.isActive);
  const [templateInitializedForTicketId, setTemplateInitializedForTicketId] = useState<number | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(null);
  const [templateFields, setTemplateFields] = useState<TicketTemplateField[] | null>(null);
  const [templateValues, setTemplateValues] = useState<Record<string, string>>({});
  const [templateDescription, setTemplateDescription] = useState("");
  const [templateEditorDirty, setTemplateEditorDirty] = useState(false);
  const [trackingDeviceTypes, setTrackingDeviceTypes] = useState<Array<{ id: number; name: string }>>([]);
  const [cameraDeviceTypes, setCameraDeviceTypes] = useState<Array<{ id: number; name: string }>>([]);
  const [deviceTypesError, setDeviceTypesError] = useState("");
  const [deviceTypesRetry, setDeviceTypesRetry] = useState(0);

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
      } catch (error) {
        setDeviceTypesError(error instanceof Error ? error.message : "Device types could not be loaded.");
      }
    };
    void loadDeviceTypes();
  }, [deviceTypesRetry]);

  useEffect(() => {
    if (!ticket || !templatesQuery.isSuccess || templateInitializedForTicketId === ticket.id) return;

    const savedValues = new Map<string, string>();
    for (const savedField of ticket.templateData ?? []) {
      const value = String(savedField.value ?? "");
      savedValues.set(normalizeTemplateFieldKey(savedField.key), value);
      savedValues.set(normalizeTemplateFieldKey(savedField.label), value);
    }

    const savedTemplate = ticket.ticketTemplateId == null
      ? undefined
      : templates.find((template) => template.id === ticket.ticketTemplateId);
    const candidates = activeTemplates.map((template) => {
      const fields = getTemplateFields(template);
      const extracted = extractTemplateValues(String(ticket.description ?? ""), fields);
      const savedMatches = fields.filter((field) =>
        savedValues.has(normalizeTemplateFieldKey(field.key))
        || savedValues.has(normalizeTemplateFieldKey(field.label))
      ).length;
      return { template, fields, extracted, score: savedMatches * 1000 + Object.keys(extracted.values).length };
    }).filter((candidate) => candidate.fields.length && candidate.score > 0)
      .sort((left, right) => right.score - left.score);

    const matched = savedTemplate
      ? {
          template: savedTemplate,
          fields: getTemplateFields(savedTemplate),
          extracted: extractTemplateValues(String(ticket.description ?? ""), getTemplateFields(savedTemplate)),
        }
      : candidates.length > 0 && candidates[0].score !== candidates[1]?.score
        ? candidates[0]
        : undefined;
    if (matched) {
      setSelectedTemplateId(matched.template.id);
      setTemplateFields(matched.fields);
      setTemplateValues(Object.fromEntries(matched.fields.map((field) => [
        field.key,
        savedValues.get(normalizeTemplateFieldKey(field.key))
          ?? savedValues.get(normalizeTemplateFieldKey(field.label))
          ?? matched.extracted.values[field.key]
          ?? field.value
          ?? "",
      ])));
      setTemplateDescription(matched.extracted.description);
      setTemplateEditorDirty(false);
    } else {
      setSelectedTemplateId(null);
      setTemplateFields(null);
      setTemplateValues({});
      setTemplateDescription(String(ticket.description ?? ""));
      setTemplateEditorDirty(false);
    }
    setTemplateInitializedForTicketId(ticket.id);
  }, [activeTemplates, templateInitializedForTicketId, templatesQuery.isSuccess, ticket]);

  const applyTemplate = (templateId: string) => {
    if (templateId === "none") {
      const currentDetails = (templateFields ?? []).map((field) =>
        `${field.label}: ${templateValues[field.key] ?? ""}`
      );
      setTemplateDescription((description) => [currentDetails.join("\n"), description].filter(Boolean).join("\n\n"));
      setSelectedTemplateId(null);
      setTemplateFields(null);
      setTemplateValues({});
      setTemplateEditorDirty(true);
      return;
    }

    const template = activeTemplates.find((candidate) => String(candidate.id) === templateId);
    if (!template) return;

    const fields = getTemplateFields(template);
    const extracted = extractTemplateValues(templateDescription || String(ticket?.description ?? ""), fields);
    const savedValues = new Map<string, string>();
    for (const savedField of ticket?.templateData ?? []) {
      const value = String(savedField.value ?? "");
      savedValues.set(normalizeTemplateFieldKey(savedField.key), value);
      savedValues.set(normalizeTemplateFieldKey(savedField.label), value);
    }
    setSelectedTemplateId(template.id);
    setTemplateFields(fields);
    setTemplateValues(Object.fromEntries(fields.map((field) => [
      field.key,
      savedValues.get(normalizeTemplateFieldKey(field.key))
        ?? savedValues.get(normalizeTemplateFieldKey(field.label))
        ?? extracted.values[field.key]
        ?? field.value
        ?? "",
    ])));
    setTemplateDescription(extracted.description);
    setTemplateEditorDirty(true);
  };

  const saveTemplateDetails = async () => {
    if (!ticket) return;
    const missing = (templateFields ?? []).filter((field) => field.required && !templateValues[field.key]?.trim());
    if (missing.length) {
      toast({
        title: "Complete required template fields",
        description: missing.map((field) => field.label).join(", "),
        variant: "destructive",
      });
      return;
    }

    try {
      await updateTicket.mutateAsync({
        id: ticketId,
        data: {
          description: templateDescription.trim(),
          templateData: (templateFields ?? []).map((field) => ({
            key: field.key,
            label: field.label,
            value: templateValues[field.key] ?? "",
          })),
          ticketTemplateId: selectedTemplateId,
        },
      });
      setTemplateEditorDirty(false);
    } catch (error) {
      toast({
        title: "Could not save template details",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    }
  };

  const updateTicket = useUpdateTicket({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetTicketQueryKey(ticketId) });
        queryClient.invalidateQueries({ queryKey: getListTicketsQueryKey() });
        toast({ title: "Ticket updated successfully" });
      }
    }
  });

  useEffect(() => {
    setScheduledAtInput(ticket?.scheduledAt ? toLocalDateTimeInput(ticket.scheduledAt) : "");
  }, [ticket?.scheduledAt]);

  const createComment = useCreateTicketComment({
    mutation: {
      onSuccess: () => {
        setNewComment("");
        setCommentAttachments([]);
        queryClient.invalidateQueries({ queryKey: getListTicketCommentsQueryKey(ticketId) });
        toast({ title: "Comment added" });
      }
    }
  });

  const [newComment, setNewComment] = useState("");
  const [isInternal, setIsInternal] = useState(false);
  const [commentAttachments, setCommentAttachments] = useState<TicketAttachment[]>([]);
  const [mergeDialogOpen, setMergeDialogOpen] = useState(false);
  const [kbaDialogOpen, setKbaDialogOpen] = useState(false);
  const [fieldWorkDialogOpen, setFieldWorkDialogOpen] = useState(false);
  const [fieldWorkSaving, setFieldWorkSaving] = useState(false);
  const [fieldWorkForm, setFieldWorkForm] = useState({
    workType: "field_visit" as "remote" | "software_only" | "field_visit",
    serviceType: "repair",
    workScope: "",
    conversionReason: "",
    siteName: "",
    siteAddress: "",
    reg: "",
    fleetNum: "",
    deviceId: "",
  });
  const [kbaTitle, setKbaTitle] = useState("");
  const [kbaSummary, setKbaSummary] = useState("");
  const [kbaContent, setKbaContent] = useState("");
  const [isCreatingKba, setIsCreatingKba] = useState(false);
  const [isSavingAttachment, setIsSavingAttachment] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<TicketAttachment | null>(null);
  const [stockItems, setStockItems] = useState<StockItem[]>([]);
  const [fieldAgents, setFieldAgents] = useState<FieldAgent[]>([]);
  const [stockUsage, setStockUsage] = useState<TicketStockUsage[]>([]);
  const [stockUsesJobCards, setStockUsesJobCards] = useState<boolean | null>(null);
  const [selectedFieldAgentId, setSelectedFieldAgentId] = useState("");
  const [selectedStockId, setSelectedStockId] = useState("");
  const [stockQuantity, setStockQuantity] = useState("1");
  const [isSavingStockUsage, setIsSavingStockUsage] = useState(false);
  const mentionSuggestions = getMentionCandidates(newComment, contacts);
  const canTriageService = user?.role === "admin"
    || user?.role === "supervisor"
    || user?.department === "scheduling";

  const { uploadFile, isUploading } = useUpload({
    onError: (error) => toast({ title: "Upload failed", description: error.message, variant: "destructive" }),
  });

  const handleStatusChange = (status: TicketStatus) => {
    updateTicket.mutate(
      { id: ticketId, data: { status } },
      {
        onSuccess: () => {
          if (status === "closed") void loadStock();
        },
        onError: (error) => toast({
          title: "Could not update ticket status",
          description: error instanceof Error ? error.message : "Please try again.",
          variant: "destructive",
        }),
      },
    );
  };

  const saveScheduledAt = () => {
    const scheduledAt = scheduledAtInput ? new Date(scheduledAtInput) : null;
    if (scheduledAt && Number.isNaN(scheduledAt.getTime())) {
      toast({ title: "Invalid booking date and time", variant: "destructive" });
      return;
    }
    updateTicket.mutate(
      { id: ticketId, data: { scheduledAt: scheduledAt?.toISOString() ?? null } },
      { onError: () => toast({ title: "Could not save booking date and time", variant: "destructive" }) },
    );
  };

  const loadStock = async () => {
    try {
      const [stockResponse, agentsResponse, usageResponse] = await Promise.all([
        fetch(getApiUrl("/api/stock"), { headers: getAuthHeaders() }),
        fetch(getApiUrl("/api/stock/field-agents"), { headers: getAuthHeaders() }),
        fetch(getApiUrl(`/api/tickets/${ticketId}/stock-usage`), { headers: getAuthHeaders() }),
      ]);
      const [stockPayload, agentsPayload, usagePayload] = await Promise.all([
        stockResponse.json().catch(() => ({})),
        agentsResponse.json().catch(() => ({})),
        usageResponse.json().catch(() => ({})),
      ]);
      if (!stockResponse.ok || !agentsResponse.ok || !usageResponse.ok) {
        throw new Error(stockPayload.error || agentsPayload.error || usagePayload.error || "Could not load ticket stock details.");
      }
      setStockItems(stockPayload.data ?? []);
      setFieldAgents(agentsPayload.data ?? []);
      setStockUsage(usagePayload.data ?? []);
      setStockUsesJobCards(usagePayload.jobCardWorkflow === true);
    } catch (loadError) {
      toast({
        title: "Could not load stock details",
        description: loadError instanceof Error ? loadError.message : "Please refresh and try again.",
        variant: "destructive",
      });
    }
  };

  useEffect(() => {
    if (ticketId) void loadStock();
  }, [ticketId]);

  const handleAddStockUsage = async () => {
    const quantity = Number(stockQuantity);
    if (!selectedFieldAgentId || !selectedStockId || !Number.isSafeInteger(quantity) || quantity < 1) return;

    setIsSavingStockUsage(true);
    try {
      const response = await fetch(getApiUrl(`/api/tickets/${ticketId}/stock-usage`), {
        method: "POST",
        headers: { ...getAuthHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({
          fieldAgentId: Number(selectedFieldAgentId),
          items: [{ stockItemId: Number(selectedStockId), quantity }],
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Could not record ticket stock usage.");
      setSelectedStockId("");
      setStockQuantity("1");
      await loadStock();
      toast({ title: "Stock use recorded", description: "The Field Agent’s balance was reduced immediately." });
    } catch (saveError) {
      toast({
        title: "Could not record stock use",
        description: saveError instanceof Error ? saveError.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsSavingStockUsage(false);
    }
  };

  const handleRemoveStockUsage = async (usageId: number) => {
    try {
      const response = await fetch(getApiUrl(`/api/tickets/${ticketId}/stock-usage/${usageId}`), {
        method: "DELETE",
        headers: getAuthHeaders(),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Could not remove stock use.");
      setStockUsage((current) => current.filter((usage) => usage.id !== usageId));
      toast({ title: "Stock use removed" });
    } catch (removeError) {
      toast({
        title: "Could not remove stock use",
        description: removeError instanceof Error ? removeError.message : "Please try again.",
        variant: "destructive",
      });
    }
  };

  const handlePriorityChange = (priority: TicketPriority) => {
    updateTicket.mutate({ id: ticketId, data: { priority } });
  };

  const handleAssigneeChange = (value: string) => {
    updateTicket.mutate({
      id: ticketId,
      data: { assigneeId: value === "unassigned" ? null : Number(value) },
    });
  };

  const handleDepartmentChange = (value: string) => {
    if (!ticket) return;
    const department: SupportDepartment | null = value === "unassigned"
      ? null
      : departmentOptions.find(([option]) => option === value)?.[0] ?? null;
    if (value !== "unassigned" && department === null) return;
    const assigneeId = ticket.assignee?.department === department ? ticket.assigneeId : null;
    updateTicket.mutate({
      id: ticketId,
      data: { department, assigneeId },
    });
  };

  const handleAddComment = () => {
    if (!newComment.trim()) return;
    createComment.mutate({
      id: ticketId,
      data: {
        body: newComment,
        isPublic: !isInternal,
        attachments: commentAttachments,
      }
    });
  };

  const handleCommentAttachment = async (file: File) => {
    setIsSavingAttachment(true);
    const uploaded = await uploadFile(file);
    setIsSavingAttachment(false);
    if (!uploaded) return;
    setCommentAttachments((current) => [
      ...current,
      {
        name: uploaded.metadata.name,
        size: uploaded.metadata.size,
        contentType: uploaded.metadata.contentType,
        objectPath: uploaded.objectPath,
        uploadedAt: new Date().toISOString(),
      },
    ]);
  };

  const openKbaDialog = () => {
    const publicReplies = Array.isArray(comments)
      ? comments.filter((comment) => comment.isPublic && comment.body.trim()).map((comment) => comment.body.trim())
      : [];
    setKbaTitle(ticket?.subject ?? "");
    setKbaSummary("");
    setKbaContent([ticket?.description?.trim(), ...publicReplies].filter(Boolean).join("\n\n"));
    setKbaDialogOpen(true);
  };

  const openFieldWorkDialog = () => {
    setFieldWorkForm({
      workType: "field_visit",
      serviceType: "repair",
      workScope: ticket?.description ?? "",
      conversionReason: "",
      siteName: ticket?.siteName ?? "",
      siteAddress: ticket?.siteAddress ?? "",
      reg: ticket?.reg ?? "",
      fleetNum: ticket?.fleetNum ?? "",
      deviceId: ticket?.deviceId ?? "",
    });
    setFieldWorkDialogOpen(true);
  };

  const convertToFieldWork = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!ticket) return;
    setFieldWorkSaving(true);
    try {
      const token = localStorage.getItem("userToken") || localStorage.getItem("auth_token") || localStorage.getItem("token");
      const response = await fetch(getApiUrl(`/api/service-workflow/${ticket.id}/triage`), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          workType: fieldWorkForm.workType,
          serviceType: fieldWorkForm.serviceType,
          workScope: fieldWorkForm.workScope,
          conversionReason: fieldWorkForm.conversionReason,
          siteId: ticket.siteId ?? null,
          siteName: fieldWorkForm.siteName,
          siteAddress: fieldWorkForm.siteAddress,
          reg: fieldWorkForm.reg,
          fleetNum: fieldWorkForm.fleetNum,
          deviceId: fieldWorkForm.deviceId,
          vin: ticket.vin,
          engine: ticket.engine,
          odo: ticket.odo,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error ?? `Unable to convert ticket (${response.status}).`);
      setFieldWorkDialogOpen(false);
      await queryClient.invalidateQueries({ queryKey: getGetTicketQueryKey(ticket.id) });
      await queryClient.invalidateQueries({ queryKey: getListTicketsQueryKey() });
      setLocation(`/service-tickets?ticketId=${ticket.id}`);
    } catch (error) {
      toast({
        title: "Unable to convert ticket to field work",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setFieldWorkSaving(false);
    }
  };

  const createKbaFromTicket = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsCreatingKba(true);
    try {
      const token = localStorage.getItem("userToken") || localStorage.getItem("auth_token") || localStorage.getItem("token");
      const response = await fetch(getApiUrl("/api/knowledge-base/from-ticket"), {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          sourceTicketId: ticketId,
          title: kbaTitle,
          summary: kbaSummary,
          content: kbaContent,
          tags: ticket?.tags ?? [],
          status: "draft",
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error ?? `Unable to create article (${response.status})`);
      setKbaDialogOpen(false);
      toast({ title: "Knowledge article draft created" });
      setLocation(`/knowledge-base/${payload.id}`);
    } catch (error) {
      toast({
        title: "Unable to create knowledge article",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsCreatingKba(false);
    }
  };

  const handleAttachment = async (file: File) => {
    if (!ticket) return;
    setIsSavingAttachment(true);
    const uploaded = await uploadFile(file);
    if (!uploaded) {
      setIsSavingAttachment(false);
      return;
    }

    const attachment: TicketAttachment = {
      name: uploaded.metadata.name,
      size: uploaded.metadata.size,
      contentType: uploaded.metadata.contentType,
      objectPath: uploaded.objectPath,
      uploadedAt: new Date().toISOString(),
    };
    updateTicket.mutate({
      id: ticketId,
      data: { attachments: [...(ticket.attachments ?? []), attachment] },
    }, {
      onSuccess: () => toast({ title: "Attachment added" }),
      onSettled: () => setIsSavingAttachment(false),
    });
  };

  const attachmentUrl = (objectPath: string, inline = false) => {
    const relativePath = objectPath.replace(/^\/objects\//, "");
    const token = localStorage.getItem("userToken") || localStorage.getItem("auth_token") || localStorage.getItem("token") || "";
    const url = getApiUrl(`/api/storage/objects/${relativePath}`);
    const params = new URLSearchParams();
    if (token) params.set("token", token);
    if (inline) params.set("inline", "true");
    const query = params.toString();
    return query ? `${url}?${query}` : url;
  };

  const isImageAttachment = (attachment: TicketAttachment) =>
    attachment.contentType?.toLowerCase().startsWith("image/") ?? false;

  const showAttachmentPreview = (attachment: TicketAttachment) => {
    if (isImageAttachment(attachment)) setPreviewAttachment(attachment);
  };

  const formatFileSize = (size: number) => {
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  };

  if (isLoadingTicket) {
    return (
      <AppLayout>
        <div className="flex-1 p-8">Loading ticket...</div>
      </AppLayout>
    );
  }

  if (!ticket) {
    return (
      <AppLayout>
        <div className="flex-1 p-8 text-center text-muted-foreground">Ticket not found</div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="flex-1 flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="border-b border-border bg-card px-8 py-4 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-4">
            <Link href="/tickets">
              <Button variant="ghost" size="icon" className="rounded-full">
                <ArrowLeft className="h-4 w-4" />
              </Button>
            </Link>
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-bold tracking-tight">{ticket.subject}</h1>
                <Badge variant="secondary" className="font-mono text-xs">#{ticket.id}</Badge>
              </div>
              <div className="flex items-center gap-2 mt-1 text-sm text-muted-foreground">
                <span>Created {formatRelativeTime(ticket.createdAt)}</span>
                <span>•</span>
                <span>via <span className="capitalize">{ticket.channel}</span></span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={openKbaDialog}>
              <BookOpen className="mr-2 h-4 w-4" /> Create KBA
            </Button>
            {ticket.status !== 'solved' && ticket.status !== 'closed' && !ticket.mergedIntoId && (
              <>
                <Button
                  onClick={() => setMergeDialogOpen(true)}
                  variant="outline"
                  className="text-violet-600 hover:text-violet-700 hover:bg-violet-50 dark:hover:bg-violet-950"
                >
                  <GitMerge className="mr-2 h-4 w-4" /> Merge
                </Button>
                {stockUsesJobCards === true ? (
                  <Link href={`/service-tickets?ticketId=${ticket.id}`}>
                    <Button variant="outline">
                      <ArrowRight className="mr-2 h-4 w-4" /> Complete Service Workflow
                    </Button>
                  </Link>
                ) : stockUsesJobCards === false ? (
                  <>
                    {canTriageService && (
                      <Button onClick={openFieldWorkDialog} variant="outline">
                        <ArrowRight className="mr-2 h-4 w-4" /> Start Service Triage
                      </Button>
                    )}
                    <Button onClick={() => handleStatusChange('solved')} variant="outline" className="text-green-600 hover:text-green-700 hover:bg-green-50">
                      <CheckCircle2 className="mr-2 h-4 w-4" /> Mark as Solved
                    </Button>
                  </>
                ) : null}
              </>
            )}
          </div>
        </div>

        <Dialog open={kbaDialogOpen} onOpenChange={setKbaDialogOpen}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>Create knowledge article from ticket #{ticket.id}</DialogTitle>
              <DialogDescription>
                Review and edit the draft before saving. Only the ticket description and public replies are included; internal notes are excluded.
              </DialogDescription>
            </DialogHeader>
            <form className="space-y-4" onSubmit={createKbaFromTicket}>
              <div className="space-y-2">
                <Label htmlFor="ticket-kba-title">Title</Label>
                <Input id="ticket-kba-title" required maxLength={200} value={kbaTitle} onChange={(event) => setKbaTitle(event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ticket-kba-summary">Summary</Label>
                <Input id="ticket-kba-summary" maxLength={500} value={kbaSummary} onChange={(event) => setKbaSummary(event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ticket-kba-content">Article content</Label>
                <Textarea id="ticket-kba-content" className="min-h-56" required maxLength={50000} value={kbaContent} onChange={(event) => setKbaContent(event.target.value)} />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setKbaDialogOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={isCreatingKba}>{isCreatingKba ? "Creating..." : "Save as draft"}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={fieldWorkDialogOpen} onOpenChange={setFieldWorkDialogOpen}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>Start Service Triage</DialogTitle>
              <DialogDescription>
                This keeps the same Ticket and routes it by the work required. No Job Card is created until field work is prepared, assigned, and scheduled.
              </DialogDescription>
            </DialogHeader>
            <form className="space-y-4" onSubmit={convertToFieldWork}>
              <div className="space-y-2">
                <Label>Work Required</Label>
                <Select value={fieldWorkForm.workType} onValueChange={(workType: "remote" | "software_only" | "field_visit") => setFieldWorkForm((current) => ({ ...current, workType }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="remote">Remote Support</SelectItem>
                    <SelectItem value="software_only">Software Work Only</SelectItem>
                    <SelectItem value="field_visit">Field Visit</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Service Type</Label>
                <Select value={fieldWorkForm.serviceType} onValueChange={(serviceType) => setFieldWorkForm((current) => ({ ...current, serviceType }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {["repair", "new_install", "removal", "additional_unit", "maintenance", "other"].map((serviceType) => (
                      <SelectItem key={serviceType} value={serviceType}>{serviceType.replaceAll("_", " ")}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Work Required *</Label>
                <Textarea required maxLength={20_000} value={fieldWorkForm.workScope} onChange={(event) => setFieldWorkForm((current) => ({ ...current, workScope: event.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Reason for Field Visit *</Label>
                <Textarea required maxLength={2_000} value={fieldWorkForm.conversionReason} onChange={(event) => setFieldWorkForm((current) => ({ ...current, conversionReason: event.target.value }))} />
              </div>
              {fieldWorkForm.workType === "field_visit" && <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2"><Label>Site Name *</Label><Input required value={fieldWorkForm.siteName} onChange={(event) => setFieldWorkForm((current) => ({ ...current, siteName: event.target.value }))} /></div>
                <div className="space-y-2"><Label>Service Address *</Label><Input required value={fieldWorkForm.siteAddress} onChange={(event) => setFieldWorkForm((current) => ({ ...current, siteAddress: event.target.value }))} /></div>
                <div className="space-y-2"><Label>Registration</Label><Input value={fieldWorkForm.reg} onChange={(event) => setFieldWorkForm((current) => ({ ...current, reg: event.target.value }))} /></div>
                <div className="space-y-2"><Label>Fleet Number</Label><Input value={fieldWorkForm.fleetNum} onChange={(event) => setFieldWorkForm((current) => ({ ...current, fleetNum: event.target.value }))} /></div>
                <div className="space-y-2"><Label>Device / Asset ID</Label><Input value={fieldWorkForm.deviceId} onChange={(event) => setFieldWorkForm((current) => ({ ...current, deviceId: event.target.value }))} /></div>
              </div>}
              <p className="text-xs text-muted-foreground">Field work requires an Organisation, Contact, confirmed site, and asset identifier for work types that need one.</p>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setFieldWorkDialogOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={fieldWorkSaving || !fieldWorkForm.workScope.trim() || !fieldWorkForm.conversionReason.trim() || (fieldWorkForm.workType === "field_visit" && (!fieldWorkForm.siteName.trim() || !fieldWorkForm.siteAddress.trim() || (!["removal", "other"].includes(fieldWorkForm.serviceType) && !fieldWorkForm.reg.trim() && !fieldWorkForm.fleetNum.trim() && !fieldWorkForm.deviceId.trim())))}>
                  {fieldWorkSaving ? "Saving…" : "Record Triage"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={previewAttachment !== null} onOpenChange={(open) => !open && setPreviewAttachment(null)}>
          <DialogContent className="w-[calc(100vw-2rem)] max-w-3xl">
            <DialogHeader>
              <DialogTitle className="truncate pr-8">{previewAttachment?.name ?? "Image preview"}</DialogTitle>
            </DialogHeader>
            {previewAttachment && (
              <img
                src={attachmentUrl(previewAttachment.objectPath, true)}
                alt={previewAttachment.name}
                className="max-h-[70vh] w-full rounded object-contain"
              />
            )}
          </DialogContent>
        </Dialog>

        {/* Merged-into banner */}
        {ticket.mergedIntoId && (
          <div className="bg-violet-50 dark:bg-violet-950/40 border-b border-violet-200 dark:border-violet-800 px-8 py-3 flex items-center gap-3">
            <GitMerge className="h-4 w-4 text-violet-600 dark:text-violet-400 shrink-0" />
            <span className="text-sm text-violet-800 dark:text-violet-200">
              This ticket was merged into{" "}
              <Link href={`/tickets/${ticket.mergedIntoId}`} className="font-semibold underline hover:no-underline">
                Ticket #{ticket.mergedIntoId}
              </Link>
              {" "}and is now closed.
            </span>
            <Link href={`/tickets/${ticket.mergedIntoId}`}>
              <Button size="sm" variant="outline" className="ml-auto border-violet-300 dark:border-violet-700 text-violet-700 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900">
                View Target <ArrowRight className="ml-1 h-3 w-3" />
              </Button>
            </Link>
          </div>
        )}

        {/* Content */}
        <div className="flex-1 flex overflow-hidden">
          {/* Main Column */}
          <div className="flex-1 overflow-y-auto p-8 flex flex-col">
            <div className="flex-1 space-y-6 max-w-3xl">
              {/* Original Description */}
              <div className="flex gap-4">
                <Avatar className="h-10 w-10 border mt-1">
                  <AvatarFallback className="bg-primary/10">
                    {ticket.requester ? getInitials(ticket.requester.name) : "U"}
                  </AvatarFallback>
                </Avatar>
                <Card className="flex-1">
                  <CardHeader className="py-3 px-4 bg-muted/30 border-b border-border">
                    <div className="flex justify-between items-center">
                      <div className="font-medium text-sm">
                        {ticket.requester?.name || "Unknown User"} 
                        <span className="text-muted-foreground font-normal ml-2">reported an issue</span>
                      </div>
                      <div className="text-xs text-muted-foreground">{formatDateTime(ticket.createdAt)}</div>
                    </div>
                  </CardHeader>
                  <CardContent className="p-4 text-sm whitespace-pre-wrap">
                    {ticket.description ? renderTicketReferences(ticket.description) : "No description provided."}
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader className="py-3 px-4 border-b border-border">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-medium text-sm"><Paperclip className="h-4 w-4 text-muted-foreground" /> Attachments</div>
                    <label className="cursor-pointer">
                      <Button asChild size="sm" variant="outline" disabled={isUploading || isSavingAttachment}>
                        <span><Paperclip className="mr-2 h-3.5 w-3.5" /> {isUploading || isSavingAttachment ? "Uploading..." : "Add file"}</span>
                      </Button>
                      <input
                        type="file"
                        className="sr-only"
                        disabled={isUploading || isSavingAttachment}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.currentTarget.value = "";
                          if (file) void handleAttachment(file);
                        }}
                      />
                    </label>
                  </div>
                </CardHeader>
                <CardContent className="p-4">
                  {ticket.attachments?.length ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {ticket.attachments.map((attachment) => (
                        <div key={`${attachment.objectPath}-${attachment.uploadedAt}`} className="overflow-hidden rounded-md border">
                          {isImageAttachment(attachment) && (
                            <button
                              type="button"
                              onClick={() => showAttachmentPreview(attachment)}
                              className="block w-full cursor-zoom-in bg-muted/30 p-2"
                              aria-label={`Preview ${attachment.name}`}
                            >
                              <img
                                src={attachmentUrl(attachment.objectPath, true)}
                                alt={attachment.name}
                                className="mx-auto max-h-48 max-w-full rounded object-contain"
                                loading="lazy"
                              />
                            </button>
                          )}
                          <a
                            href={attachmentUrl(attachment.objectPath)}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center gap-3 p-3 transition-colors hover:bg-muted/50"
                          >
                            <FileText className="h-8 w-8 shrink-0 text-primary" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium">{attachment.name}</span>
                              <span className="text-xs text-muted-foreground">{formatFileSize(attachment.size)} · {attachment.contentType}</span>
                            </span>
                            <Download className="h-4 w-4 shrink-0 text-muted-foreground" />
                          </a>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">No files attached yet.</p>
                  )}
                </CardContent>
              </Card>

              {/* Comments Thread */}
              {isLoadingComments ? (
                <div className="text-center py-4 text-sm text-muted-foreground">Loading conversation...</div>
              ) : (
                <div className="space-y-6">
                  {comments?.map((comment) => (
                    <div key={comment.id} className="flex gap-4">
                      <Avatar className="h-10 w-10 border mt-1">
                        <AvatarFallback className={comment.authorRole === 'agent' || comment.authorRole === 'admin' ? "bg-primary text-primary-foreground" : "bg-primary/10"}>
                          {comment.authorName ? getInitials(comment.authorName) : "U"}
                        </AvatarFallback>
                      </Avatar>
                      <Card className={`flex-1 ${!comment.isPublic ? 'border-yellow-200 bg-yellow-50/30 dark:border-yellow-900/50 dark:bg-yellow-900/10' : ''}`}>
                        <CardHeader className={`py-3 px-4 border-b border-border ${!comment.isPublic ? 'bg-yellow-100/50 dark:bg-yellow-900/20' : 'bg-muted/30'}`}>
                          <div className="flex justify-between items-center">
                            <div className="font-medium text-sm flex items-center gap-2">
                              {comment.authorName || "Unknown"}
                              {comment.authorRole && (comment.authorRole === 'agent' || comment.authorRole === 'admin') && (
                                <Badge variant="secondary" className="text-[10px] h-5 px-1.5">Support</Badge>
                              )}
                              {!comment.isPublic && (
                                <Badge variant="outline" className="text-[10px] h-5 px-1.5 bg-yellow-100 text-yellow-800 border-yellow-200 dark:bg-yellow-900/50 dark:text-yellow-200 dark:border-yellow-800">
                                  <Lock className="w-3 h-3 mr-1" /> Internal Note
                                </Badge>
                              )}
                            </div>
                            <div className="text-xs text-muted-foreground">{formatDateTime(comment.createdAt)}</div>
                          </div>
                        </CardHeader>
                        <CardContent className="p-4 text-sm whitespace-pre-wrap">
                          {renderTicketReferences(comment.body)}
                          {comment.attachments?.length > 0 && (
                            <div className="mt-4 grid gap-2 sm:grid-cols-2">
                              {comment.attachments.map((attachment) => (
                                <div key={`${attachment.objectPath}-${attachment.uploadedAt}`} className="overflow-hidden rounded-md border bg-background text-sm">
                                  {isImageAttachment(attachment) && (
                                    <button
                                      type="button"
                                      onClick={() => showAttachmentPreview(attachment)}
                                      className="block w-full cursor-zoom-in bg-muted/30 p-2"
                                      aria-label={`Preview ${attachment.name}`}
                                    >
                                      <img
                                        src={attachmentUrl(attachment.objectPath, true)}
                                        alt={attachment.name}
                                        className="mx-auto max-h-40 max-w-full rounded object-contain"
                                        loading="lazy"
                                      />
                                    </button>
                                  )}
                                  <a
                                    href={attachmentUrl(attachment.objectPath)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="flex items-center gap-2 p-2 transition-colors hover:bg-muted/50"
                                  >
                                    <FileText className="h-5 w-5 shrink-0 text-primary" />
                                    <span className="min-w-0 flex-1">
                                      <span className="block truncate font-medium">{attachment.name}</span>
                                      <span className="block truncate text-xs text-muted-foreground">
                                        {formatFileSize(attachment.size)} · {attachment.contentType}
                                      </span>
                                    </span>
                                    <Download className="h-4 w-4 shrink-0 text-muted-foreground" />
                                  </a>
                                </div>
                              ))}
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    </div>
                  ))}
                </div>
              )}
              
              {/* Comment Input */}
              <div className="mt-8">
                <Card>
                  <div className="flex border-b border-border">
                    <button 
                      className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${!isInternal ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
                      onClick={() => setIsInternal(false)}
                    >
                      <Globe className="h-4 w-4" /> Public Reply
                    </button>
                    <button 
                      className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${isInternal ? 'border-yellow-500 text-yellow-600 dark:text-yellow-500' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
                      onClick={() => setIsInternal(true)}
                    >
                      <Lock className="h-4 w-4" /> Internal Note
                    </button>
                  </div>
                  <div className={`p-4 ${isInternal ? 'bg-yellow-50/50 dark:bg-yellow-900/10' : ''}`}>
                    <div className="space-y-2">
                      <Textarea 
                        placeholder={isInternal ? "Add an internal note (only visible to agents)... @name or @email" : "Type your reply to the customer... @name or @email"}
                        className={`min-h-[120px] resize-y ${isInternal ? 'border-yellow-200 focus-visible:ring-yellow-500 dark:border-yellow-900/50' : ''}`}
                        value={newComment}
                        onChange={(e) => setNewComment(e.target.value)}
                      />
                      <MacroSelector
                        scope={isInternal ? "internal_comment" : "public_comment"}
                        context={{ ticket, user }}
                        ticketId={ticketId}
                        userId={user?.id}
                        onInsert={(content) => setNewComment((current) => current ? `${current}\n\n${content}` : content)}
                      />
                      {mentionSuggestions.length > 0 && (
                        <div className="rounded-md border bg-muted/20 p-2">
                          <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Mention a contact</p>
                          <div className="flex flex-wrap gap-2">
                            {mentionSuggestions.map((contact) => (
                              <button
                                key={contact.id}
                                type="button"
                                className="rounded-full border bg-background px-2.5 py-1 text-xs hover:bg-accent"
                                onClick={() => setNewComment((current) => replaceLastMention(current, contact))}
                              >
                                {contact.name} · {contact.email}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                    {commentAttachments.length > 0 && (
                      <div className="mt-3 space-y-2">
                        {commentAttachments.map((attachment, index) => (
                          <div key={`${attachment.objectPath}-${attachment.uploadedAt}`} className="flex items-center gap-2 rounded-md border bg-background p-2 text-sm">
                            <FileText className="h-4 w-4 shrink-0 text-primary" />
                            <span className="min-w-0 flex-1 truncate">{attachment.name}</span>
                            <span className="text-xs text-muted-foreground">{formatFileSize(attachment.size)}</span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-muted-foreground"
                              onClick={() => setCommentAttachments((current) => current.filter((_, attachmentIndex) => attachmentIndex !== index))}
                            >
                              Remove
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex justify-between items-center mt-4">
                      <div className="text-xs text-muted-foreground">
                        {isInternal ? "This note will not be visible to the customer." : "The customer will receive an email notification."}
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="cursor-pointer">
                          <Button asChild type="button" variant="outline" size="sm" disabled={isUploading || isSavingAttachment || createComment.isPending}>
                            <span><Paperclip className="mr-2 h-3.5 w-3.5" /> {isUploading || isSavingAttachment ? "Uploading..." : "Attach file"}</span>
                          </Button>
                          <input
                            type="file"
                            className="sr-only"
                            disabled={isUploading || isSavingAttachment || createComment.isPending}
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              event.currentTarget.value = "";
                              if (file) void handleCommentAttachment(file);
                            }}
                          />
                        </label>
                        <Button
                          onClick={handleAddComment}
                          disabled={createComment.isPending || !newComment.trim() || isUploading || isSavingAttachment}
                          className={isInternal ? "bg-yellow-600 hover:bg-yellow-700 text-white" : ""}
                        >
                          {createComment.isPending ? "Sending..." : "Submit"} <Send className="ml-2 h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </Card>
              </div>
            </div>
          </div>

          {/* Right Sidebar */}
          <div className="w-80 border-l border-border bg-muted/10 p-6 flex flex-col gap-6 overflow-y-auto">
            {/* Properties */}
            <div className="space-y-4">
              <h3 className="font-semibold text-sm uppercase tracking-wider text-muted-foreground">Ticket Details</h3>
              
              <div className="space-y-3">
                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="text-sm text-muted-foreground">Status</span>
                  {stockUsesJobCards === false ? (
                    <Select value={ticket.status} onValueChange={(v) => handleStatusChange(v as TicketStatus)}>
                      <SelectTrigger className="col-span-2 h-8 text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="open">Open</SelectItem>
                        <SelectItem value="pending">Pending</SelectItem>
                        <SelectItem value="on_hold">On Hold</SelectItem>
                        <SelectItem value="solved">Solved</SelectItem>
                        <SelectItem value="closed">Closed</SelectItem>
                      </SelectContent>
                    </Select>
                  ) : (
                    <span className="col-span-2 rounded-md border px-2 py-1 text-xs text-muted-foreground">
                      {stockUsesJobCards === true ? "Managed by Service Workflow" : "Checking workflow…"}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="text-sm text-muted-foreground">Priority</span>
                  <Select value={ticket.priority} onValueChange={(v) => handlePriorityChange(v as TicketPriority)}>
                    <SelectTrigger className="col-span-2 h-8 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="low">Low</SelectItem>
                      <SelectItem value="normal">Normal</SelectItem>
                      <SelectItem value="high">High</SelectItem>
                      <SelectItem value="urgent">Urgent</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="text-sm text-muted-foreground">Type</span>
                  <div className="col-span-2 text-sm capitalize">{ticket.type}</div>
                </div>

                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="text-sm text-muted-foreground">Channel</span>
                  <div className="col-span-2 text-sm capitalize">{ticket.channel}</div>
                </div>
              </div>
            </div>

            <div className="space-y-3 border-t border-border pt-4">
              <div>
                <h3 className="font-semibold text-sm uppercase tracking-wider text-muted-foreground">Stock used</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  {stockUsesJobCards
                    ? "Stock for managed service work must be recorded against a Job Card, where applicable."
                    : "The selected Field Agent’s balance is deducted when stock is added."}
                </p>
              </div>
              {stockUsesJobCards ? (
                <Link
                  href={`/service-tickets?ticketId=${ticket.id}`}
                  className="inline-flex text-sm font-medium text-primary underline-offset-2 hover:underline"
                >
                  Open linked Job Card to view or record stock
                </Link>
              ) : (
                <>
              {stockUsage.length ? (
                <div className="space-y-2">
                  {stockUsage.map((usage) => (
                    <div key={usage.id} className="rounded-md border px-3 py-2 text-sm">
                      <div className="flex items-center justify-between gap-3">
                        <span className="min-w-0">{usage.stockItemName}</span>
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{usage.quantity} {usage.unit}</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Remove ${usage.stockItemName} from ticket`}
                            onClick={() => void handleRemoveStockUsage(usage.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {usage.deductedAt
                          ? `Deducted from ${usage.fieldAgentName ?? "legacy stock"}`
                          : "Not deducted"}
                      </div>
                    </div>
                  ))}
                </div>
              ) : <p className="text-sm text-muted-foreground">No stock recorded on this ticket.</p>}

              {ticket.status !== "closed" && (
                <div className="space-y-2">
                  <Select
                    value={selectedFieldAgentId}
                    onValueChange={(value) => {
                      setSelectedFieldAgentId(value);
                      setSelectedStockId("");
                    }}
                  >
                    <SelectTrigger aria-label="Select Field Agent">
                      <SelectValue placeholder="Select Field Agent" />
                    </SelectTrigger>
                    <SelectContent>
                      {fieldAgents.map((agent) => (
                        <SelectItem key={agent.id} value={String(agent.id)}>{agent.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select value={selectedStockId} onValueChange={setSelectedStockId}>
                    <SelectTrigger aria-label="Select stock item">
                      <SelectValue placeholder={selectedFieldAgentId ? "Select stock item" : "Select a Field Agent first"} />
                    </SelectTrigger>
                    <SelectContent>
                      {stockItems
                        .filter((item) => {
                          const agent = fieldAgents.find((entry) => String(entry.id) === selectedFieldAgentId);
                          return agent?.inventory.some((balance) => balance.stockItemId === item.id && balance.quantityOnHand > 0);
                        })
                        .map((item) => {
                          const agent = fieldAgents.find((entry) => String(entry.id) === selectedFieldAgentId);
                          const available = agent?.inventory.find((balance) => balance.stockItemId === item.id)?.quantityOnHand ?? 0;
                          return (
                            <SelectItem key={item.id} value={String(item.id)}>
                              {item.name} · {available} {item.unit} with Field Agent
                            </SelectItem>
                          );
                        })}
                    </SelectContent>
                  </Select>
                  <div className="flex gap-2">
                    <Input
                      aria-label="Stock quantity used"
                      type="number"
                      min={1}
                      step={1}
                      value={stockQuantity}
                      onChange={(event) => setStockQuantity(event.target.value)}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isSavingStockUsage || !selectedFieldAgentId || !selectedStockId || !Number.isSafeInteger(Number(stockQuantity)) || Number(stockQuantity) < 1}
                      onClick={() => void handleAddStockUsage()}
                    >
                      {isSavingStockUsage ? "Saving..." : "Add"}
                    </Button>
                  </div>
                  {!stockItems.length && <p className="text-xs text-muted-foreground">Add stock items on the Stock page first.</p>}
                  {!fieldAgents.length && <p className="text-xs text-muted-foreground">Add Field Agents on the Stock page first.</p>}
                  {!!fieldAgents.length && !stockItems.some((item) => {
                    const agent = fieldAgents.find((entry) => String(entry.id) === selectedFieldAgentId);
                    return agent?.inventory.some((balance) => balance.stockItemId === item.id && balance.quantityOnHand > 0);
                  }) && selectedFieldAgentId && (
                    <p className="text-xs text-muted-foreground">No stock has been allocated to this Field Agent.</p>
                  )}
                </div>
              )}
                </>
              )}
            </div>

            <div className="space-y-3 pt-4 border-t border-border">
              <h3 className="font-semibold text-sm uppercase tracking-wider text-muted-foreground">Template details</h3>
              <div className="space-y-3">
                <Select
                  value={selectedTemplateId !== null
                    ? String(selectedTemplateId)
                    : templateEditorDirty
                      ? "none"
                      : ticket.templateData?.length
                        ? "unmatched"
                        : "none"}
                  onValueChange={applyTemplate}
                  disabled={templatesQuery.isLoading || templatesQuery.isError || updateTicket.isPending}
                >
                  <SelectTrigger aria-label="Select ticket template">
                    <SelectValue placeholder={templatesQuery.isLoading ? "Loading templates..." : "Select template"} />
                  </SelectTrigger>
                  <SelectContent>
                    {selectedTemplateId === null && !templateEditorDirty && ticket.templateData?.length ? (
                      <SelectItem value="unmatched" disabled>Choose a template to edit saved fields</SelectItem>
                    ) : null}
                    {selectedTemplateId !== null && templates.some((template) =>
                      template.id === selectedTemplateId && !template.isActive
                    ) ? (
                      <SelectItem value={String(selectedTemplateId)} disabled>
                        {templates.find((template) => template.id === selectedTemplateId)?.name} (inactive)
                      </SelectItem>
                    ) : null}
                    <SelectItem value="none">No template</SelectItem>
                    {activeTemplates.map((template) => (
                      <SelectItem key={template.id} value={String(template.id)}>{template.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {templatesQuery.isError ? (
                  <div className="text-sm text-destructive">
                    <p>Templates could not be loaded.</p>
                    <Button type="button" variant="link" size="sm" className="h-auto px-0" onClick={() => void templatesQuery.refetch()}>
                      Retry
                    </Button>
                  </div>
                ) : null}
                {!templatesQuery.isLoading && !templatesQuery.isError && !activeTemplates.length ? (
                  <p className="text-sm text-muted-foreground">No active templates available.</p>
                ) : null}

                {templateFields?.length ? (
                  <div className="space-y-3 rounded-md border bg-muted/20 p-3">
                    {templateFields.map((field) => {
                      const value = templateValues[field.key] ?? "";
                      const isChannel = field.key === "channel";
                      const isDeviceType = field.key === "deviceType" || field.key === "trackingType";
                      const deviceOptions = field.key === "trackingType" ? trackingDeviceTypes : cameraDeviceTypes;
                      const options = isChannel
                        ? Array.from({ length: 8 }, (_, index) => `Channel ${index + 1}`)
                        : deviceOptions.map((option) => option.name);
                      const fieldOptions = value && isDeviceType && !options.includes(value)
                        ? [value, ...options]
                        : options;

                      return (
                        <div key={field.key} className="space-y-1.5">
                          <Label htmlFor={`template-field-${field.key}`} className="text-xs">
                            {field.label}{field.required ? " *" : ""}
                          </Label>
                          {isChannel || isDeviceType ? (
                            <Select
                              value={value || (isDeviceType ? "none" : "")}
                              onValueChange={(nextValue) => {
                                setTemplateValues((current) => ({ ...current, [field.key]: nextValue === "none" ? "" : nextValue }));
                                setTemplateEditorDirty(true);
                              }}
                              disabled={updateTicket.isPending}
                            >
                              <SelectTrigger id={`template-field-${field.key}`}>
                                <SelectValue placeholder={isChannel ? "Select channel" : "Select device type"} />
                              </SelectTrigger>
                              <SelectContent>
                                {isDeviceType ? <SelectItem value="none">No device selected</SelectItem> : null}
                                {fieldOptions.map((option) => (
                                  <SelectItem key={option} value={option}>{option}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            <Input
                              id={`template-field-${field.key}`}
                              type={field.type === "number" ? "number" : field.type === "phone" ? "tel" : "text"}
                              value={value}
                              onChange={(event) => {
                                setTemplateValues((current) => ({ ...current, [field.key]: event.target.value }));
                                setTemplateEditorDirty(true);
                              }}
                              disabled={updateTicket.isPending}
                            />
                          )}
                        </div>
                      );
                    })}
                    {deviceTypesError ? (
                      <div className="text-xs text-destructive">
                        {deviceTypesError}{" "}
                        <Button type="button" variant="link" size="sm" className="h-auto px-0 text-xs" onClick={() => setDeviceTypesRetry((retry) => retry + 1)}>
                          Retry
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : ticket.templateData?.length ? (
                  <div className="space-y-2">
                    {ticket.templateData.map((field) => (
                      <div key={field.key} className="grid grid-cols-2 gap-2 text-sm">
                        <span className="text-muted-foreground">{field.label}</span>
                        <span className="font-medium break-words">{field.value || "—"}</span>
                      </div>
                    ))}
                    <p className="text-xs text-muted-foreground">Select an active template above to edit these fields.</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {[
                      ["Fleet Num", ticket.fleetNum],
                      ["Reg", ticket.reg],
                      ["VIN", ticket.vin],
                      ["Engine", ticket.engine],
                      ["Make", ticket.make],
                      ["Model", ticket.model],
                      ["Colour", ticket.colour],
                      ["ODO", ticket.odo],
                      ["Device ID", ticket.deviceId],
                      ["Device Cell No", ticket.deviceCellNo],
                      ["Device Type", ticket.deviceType],
                      ["Tracking IMEI", ticket.trackingImei],
                      ["Tracking Cell Num", ticket.trackingCellNum],
                      ["Tracking Type", ticket.trackingType],
                      ["VESA NUM", ticket.vesaNum],
                      ["HOURS", ticket.hours],
                    ].map(([label, value]) => value ? (
                      <div key={label} className="grid grid-cols-2 gap-2 text-sm">
                        <span className="text-muted-foreground">{label}</span>
                        <span className="font-medium break-words">{value}</span>
                      </div>
                    ) : null)}
                  </div>
                )}

                {templateFields?.length ? (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="ticket-template-description" className="text-xs">Additional description</Label>
                      <Textarea
                        id="ticket-template-description"
                        value={templateDescription}
                        onChange={(event) => {
                          setTemplateDescription(event.target.value);
                          setTemplateEditorDirty(true);
                        }}
                        rows={3}
                        disabled={updateTicket.isPending}
                      />
                    </div>
                  </>
                ) : null}
                {templateEditorDirty ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={updateTicket.isPending}
                    onClick={() => void saveTemplateDetails()}
                  >
                    {updateTicket.isPending ? "Saving..." : "Save template details"}
                  </Button>
                ) : null}
              </div>
            </div>

            {/* People */}
            <div className="space-y-4 pt-4 border-t border-border">
              <h3 className="font-semibold text-sm uppercase tracking-wider text-muted-foreground">People</h3>
              
              <div className="space-y-4">
                <div>
                  <div className="text-xs text-muted-foreground mb-1.5">Department</div>
                  <Select
                    value={ticket.department ?? ticket.assignee?.department ?? "unassigned"}
                    onValueChange={handleDepartmentChange}
                    disabled={updateTicket.isPending}
                  >
                    <SelectTrigger className="w-full h-9 text-sm"><SelectValue placeholder="Select department" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="unassigned">No department</SelectItem>
                      {departmentOptions.map(([value, label]) => (
                        <SelectItem key={value} value={value}>{label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground mb-1.5">Requester</div>
                  {ticket.requester ? (
                    <div className="flex items-center gap-3">
                      <Avatar className="h-8 w-8">
                        <AvatarFallback>{getInitials(ticket.requester.name)}</AvatarFallback>
                      </Avatar>
                      <div>
                        <Link href={`/contacts/${ticket.requester.id}`} className="text-sm font-medium hover:underline block">
                          {ticket.requester.name}
                        </Link>
                        <a href={`mailto:${ticket.requester.email}`} className="text-xs text-muted-foreground hover:underline">
                          {ticket.requester.email}
                        </a>
                      </div>
                    </div>
                  ) : (
                    <div className="text-sm text-muted-foreground italic">None</div>
                  )}
                </div>

                <div>
                  <div className="text-xs text-muted-foreground mb-1.5">Assignee</div>
                  <Select
                    value={ticket.assigneeId == null ? "unassigned" : String(ticket.assigneeId)}
                    onValueChange={handleAssigneeChange}
                    disabled={agentsQuery.isLoading || updateTicket.isPending}
                  >
                    <SelectTrigger className="w-full h-9 text-sm">
                      <SelectValue placeholder={agentsQuery.isLoading ? "Loading agents..." : "Select assignee"} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="unassigned">Unassigned</SelectItem>
                      {agentsQuery.data?.filter((agent) =>
                        agent.department === (ticket.department ?? ticket.assignee?.department),
                      ).map((agent) => (
                        <SelectItem key={agent.id} value={String(agent.id)}>
                          {agent.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {agentsQuery.isError && (
                    <div className="text-xs text-destructive mt-1.5">
                      Agents could not be loaded. Refresh and try again.
                    </div>
                  )}
                  {ticket.department === "technical_support" && (
                    <Link
                      href={`/service-tickets?ticketId=${ticket.id}`}
                      className="mt-2 inline-flex text-xs font-medium text-primary underline-offset-2 hover:underline"
                    >
                      Open linked Job Card workflow
                    </Link>
                  )}
                </div>

                {ticket.organization && (
                  <div>
                    <div className="text-xs text-muted-foreground mb-1.5">Organization</div>
                    <Link href={`/organizations/${ticket.organization.id}`} className="text-sm font-medium hover:underline flex items-center gap-2">
                      <Globe className="h-3 w-3" /> {ticket.organization.name}
                    </Link>
                    {(ticket.siteAddress || ticket.organization.address) && (
                      <div className="mt-1 text-sm text-muted-foreground">
                        {ticket.siteName ? <span className="font-medium">{ticket.siteName} · </span> : null}
                        {ticket.siteAddress ?? ticket.organization.address}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Time & SLAs */}
            <div className="space-y-4 pt-4 border-t border-border">
              <h3 className="font-semibold text-sm uppercase tracking-wider text-muted-foreground">Dates & SLA</h3>
              
              <div className="space-y-3">
                <div className="space-y-2">
                  <Label htmlFor="ticket-scheduled-at" className="text-xs font-medium">Booking date and time</Label>
                  <Input
                    id="ticket-scheduled-at"
                    type="datetime-local"
                    value={scheduledAtInput}
                    onChange={(event) => setScheduledAtInput(event.target.value)}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={updateTicket.isPending || scheduledAtInput === (ticket.scheduledAt ? toLocalDateTimeInput(ticket.scheduledAt) : "")}
                    onClick={saveScheduledAt}
                  >
                    {updateTicket.isPending ? "Saving..." : "Save booking"}
                  </Button>
                </div>
                {ticket.dueAt && (
                  <div className="flex items-start gap-2">
                    <Clock className="h-4 w-4 text-muted-foreground mt-0.5" />
                    <div>
                      <div className="text-xs font-medium">Due Date</div>
                      <div className="text-sm">{formatDateTime(ticket.dueAt)}</div>
                    </div>
                  </div>
                )}
                
                <div className="flex items-start gap-2">
                  <div className="h-4 w-4 rounded-full border flex items-center justify-center mt-0.5">
                    <div className="h-1.5 w-1.5 bg-muted-foreground rounded-full"></div>
                  </div>
                  <div>
                    <div className="text-xs font-medium">Created</div>
                    <div className="text-sm text-muted-foreground">{formatDateTime(ticket.createdAt)}</div>
                  </div>
                </div>

                {ticket.resolvedAt && (
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="h-4 w-4 text-green-500 mt-0.5" />
                    <div>
                      <div className="text-xs font-medium text-green-600 dark:text-green-500">Resolved</div>
                      <div className="text-sm text-muted-foreground">{formatDateTime(ticket.resolvedAt)}</div>
                    </div>
                  </div>
                )}
              </div>
            </div>

          </div>
        </div>
      </div>
      <MergeTicketDialog
        open={mergeDialogOpen}
        onOpenChange={setMergeDialogOpen}
        sourceTicketId={ticketId}
        sourceSubject={ticket.subject}
      />
    </AppLayout>
  );
}
