import { Feather } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  PanResponder,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { TicketAttachment } from "@workspace/api-client-react";
import { useColors } from "@/hooks/useColors";
import {
  createTicketUploadId,
  pickTicketFiles,
  uploadTicketData,
  uploadTicketFile,
} from "@/components/ticketAttachments";
import { fetchWithFallback } from "@/lib/api";
import { tokenStorage } from "@/lib/storage";

type JobCard = {
  id: number;
  ticketId: number;
  cardNumber: number;
  status: string;
  scheduledAt: string | null;
  fleetNum: string | null;
  reg: string | null;
  deviceId: string | null;
  deviceType: string | null;
  trackingImei: string | null;
  trackingType: string | null;
  make: string | null;
  model: string | null;
  colour: string | null;
  hours: string | null;
  installNotes: string | null;
  failureReason: string | null;
  photos: TicketAttachment[];
  signatures?: Array<{ id: number; signedAt: string }>;
  ticket: {
    id: number;
    subject: string;
    description: string;
    organizationName: string | null;
    contactName: string | null;
    contactEmail?: string | null;
    contactPhone?: string | null;
    siteName: string | null;
    siteAddress: string | null;
  } | null;
};

type ManagerWorkflow = {
  ticketId: number;
  subject: string;
  organizationName: string | null;
  contactName: string | null;
  serviceType: string;
  stage: string;
  softwareStatus: string | null;
  lastJobCard: {
    id: number;
    cardNumber: number;
    status: string;
    scheduledAt: string | null;
    fieldAgentId: number | null;
    fieldAgentName: string | null;
  } | null;
};

type StockItem = {
  id: number;
  name: string;
  sku: string | null;
  unit: string;
  quantityOnHand: number;
};
type FieldAgent = {
  id: number;
  inventory: { stockItemId: number; quantityOnHand: number }[];
};
type UploadedPhoto = TicketAttachment;

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = await tokenStorage.getItem("userToken");
  if (!token)
    throw new Error("Your sign-in has expired. Please sign in again.");

  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${token}`);
  headers.set("Accept", "application/json");
  if (options.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetchWithFallback(path, { ...options, headers });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      payload && typeof payload.error === "string"
        ? payload.error
        : `Request failed (HTTP ${response.status}).`;
    throw new Error(message);
  }
  if (payload === null)
    throw new Error("The server returned an invalid response.");
  return payload as T;
}

function formatDate(value: string | null) {
  if (!value) return "Not scheduled";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Schedule unavailable"
    : date.toLocaleString();
}

function encodeSvg(value: string) {
  const binary = encodeURIComponent(value).replace(
    /%([0-9A-F]{2})/g,
    (_match, hex: string) => String.fromCharCode(parseInt(hex, 16)),
  );
  return { base64: btoa(binary), size: binary.length };
}

export default function JobCardsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [cards, setCards] = useState<JobCard[]>([]);
  const [managerWorkflows, setManagerWorkflows] = useState<ManagerWorkflow[]>([]);
  const [managerMode, setManagerMode] = useState(false);
  const [selectedCard, setSelectedCard] = useState<JobCard | null>(null);
  const [technicianId, setTechnicianId] = useState<number | null>(null);
  const [stockItems, setStockItems] = useState<StockItem[]>([]);
  const [fieldAgents, setFieldAgents] = useState<FieldAgent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [stockError, setStockError] = useState("");
  const [actionError, setActionError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [actionMode, setActionMode] = useState<"complete" | "fail" | null>(
    null,
  );
  const [signatureOpen, setSignatureOpen] = useState(false);
  const [hours, setHours] = useState("");
  const [installNotes, setInstallNotes] = useState("");
  const [failureReason, setFailureReason] = useState("");
  const [stockQuantities, setStockQuantities] = useState<
    Record<number, number>
  >({});
  const [noStockUsed, setNoStockUsed] = useState(true);
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false);
  const [signaturePath, setSignaturePath] = useState("");
  const signaturePathRef = useRef("");
  const signaturePadWidth = useRef(300);

  const loadQueue = useCallback(async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);
    setError("");
    try {
      const auth = await apiRequest<{
        user: { role: "agent" | "admin" | "supervisor" } | null;
      }>("/api/auth/user");
      const isManager = auth.user?.role === "admin" || auth.user?.role === "supervisor";
      setManagerMode(isManager);

      if (isManager) {
        const payload = await apiRequest<{
          mode: string;
          data: ManagerWorkflow[];
        }>("/api/service-workflow");
        if (payload.mode !== "manager" || !Array.isArray(payload.data)) {
          throw new Error("The server returned an unexpected Service Workflow overview.");
        }
        setManagerWorkflows(payload.data);
        setCards([]);
        setTechnicianId(null);
        return;
      }

      const payload = await apiRequest<{
        mode: string;
        technician?: { id: number };
        data: JobCard[];
      }>("/api/service-workflow?mode=technician");
      if (payload.mode !== "technician") {
        throw new Error(
          "Technician Job Cards are only available to technician accounts.",
        );
      }
      if (!Array.isArray(payload.data)) {
        throw new Error("The server returned an unexpected Job Card queue.");
      }
      setCards(payload.data);
      setManagerWorkflows([]);
      setTechnicianId(payload.technician?.id ?? null);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to load your Job Cards.",
      );
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  const loadStock = useCallback(async () => {
    setStockError("");
    try {
      const [itemsPayload, agentsPayload] = await Promise.all([
        apiRequest<{ data: StockItem[] }>("/api/stock"),
        apiRequest<{ data: FieldAgent[] }>("/api/stock/field-agents"),
      ]);
      if (
        !Array.isArray(itemsPayload.data) ||
        !Array.isArray(agentsPayload.data)
      ) {
        throw new Error("The server returned an unexpected stock response.");
      }
      setStockItems(itemsPayload.data);
      setFieldAgents(agentsPayload.data);
    } catch (loadError) {
      setStockItems([]);
      setFieldAgents([]);
      setStockError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to load technician stock.",
      );
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadQueue();
      void loadStock();
    }, [loadQueue, loadStock]),
  );

  const technician = fieldAgents.find((agent) => agent.id === technicianId);
  const availableStock = useMemo(
    () =>
      stockItems.flatMap((item) => {
        const available =
          technician?.inventory.find(
            (balance) => balance.stockItemId === item.id,
          )?.quantityOnHand ?? 0;
        return available > 0 ? [{ ...item, available }] : [];
      }),
    [stockItems, technician],
  );

  const openCardById = async (cardId: number) => {
    setActionError("");
    try {
      const payload = await apiRequest<{ jobCard: JobCard }>(
        `/api/service-workflow/job-cards/${cardId}`,
      );
      setSelectedCard(payload.jobCard);
    } catch (openError) {
      setActionError(
        openError instanceof Error
          ? openError.message
          : "Unable to open this Job Card.",
      );
    }
  };

  const openCard = (card: JobCard) => openCardById(card.id);

  const refreshCard = async (cardId: number) => {
    const payload = await apiRequest<{ jobCard: JobCard }>(
      `/api/service-workflow/job-cards/${cardId}`,
    );
    setSelectedCard(payload.jobCard);
    await loadQueue(true);
  };

  const runStart = async () => {
    if (!selectedCard) return;
    setIsSaving(true);
    setActionError("");
    try {
      await apiRequest(
        `/api/service-workflow/job-cards/${selectedCard.id}/start`,
        { method: "POST", body: "{}" },
      );
      await refreshCard(selectedCard.id);
    } catch (actionFailure) {
      setActionError(
        actionFailure instanceof Error
          ? actionFailure.message
          : "Unable to start this Job Card.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const resetActionForm = () => {
    setActionMode(null);
    setHours("");
    setInstallNotes("");
    setFailureReason("");
    setStockQuantities({});
    setNoStockUsed(true);
    setPhotos([]);
  };

  const changeStockQuantity = (
    stockItemId: number,
    delta: number,
    available: number,
  ) => {
    setStockQuantities((current) => {
      const next = Math.max(
        0,
        Math.min(available, (current[stockItemId] ?? 0) + delta),
      );
      const updated = { ...current, [stockItemId]: next };
      if (!next) delete updated[stockItemId];
      return updated;
    });
    setNoStockUsed(false);
  };

  const addPhotos = async () => {
    try {
      const selectedFiles = await pickTicketFiles();
      const imageFiles = selectedFiles.filter(
        (file) =>
          file.mimeType?.toLowerCase().startsWith("image/") ||
          /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(file.name),
      );
      if (selectedFiles.length !== imageFiles.length) {
        Alert.alert(
          "Images only",
          "Non-image files were skipped. Select image files for Job Card photos.",
        );
      }
      if (!imageFiles.length) return;

      setIsUploadingPhotos(true);
      const added: UploadedPhoto[] = [];
      for (const file of imageFiles) {
        added.push(await uploadTicketFile(file, createTicketUploadId()));
      }
      setPhotos((current) => [...current, ...added]);
    } catch (uploadError) {
      Alert.alert(
        "Photo upload failed",
        uploadError instanceof Error
          ? uploadError.message
          : "Unable to upload the selected photos.",
      );
    } finally {
      setIsUploadingPhotos(false);
    }
  };

  const selectedStock = Object.entries(stockQuantities)
    .map(([stockItemId, quantity]) => ({
      stockItemId: Number(stockItemId),
      quantity,
    }))
    .filter((item) => item.quantity > 0);

  const submitCompletion = async () => {
    if (!selectedCard) return;
    const parsedHours = Number(hours);
    if (
      !Number.isFinite(parsedHours) ||
      parsedHours <= 0 ||
      parsedHours > 100
    ) {
      setActionError(
        "Enter the hours worked (greater than 0 and no more than 100).",
      );
      return;
    }
    if (!installNotes.trim()) {
      setActionError(
        "Enter installation notes before completing this Job Card.",
      );
      return;
    }
    if (!noStockUsed && selectedStock.length === 0) {
      setActionError("Record stock used or confirm that no stock was used.");
      return;
    }

    setIsSaving(true);
    setActionError("");
    try {
      const payload = await apiRequest<{ jobCard: JobCard }>(
        `/api/service-workflow/job-cards/${selectedCard.id}/complete`,
        {
          method: "POST",
          body: JSON.stringify({
            hours: parsedHours,
            installNotes: installNotes.trim(),
            stockUsed: noStockUsed ? [] : selectedStock,
            noStockUsed,
            photos,
          }),
        },
      );
      setSelectedCard(payload.jobCard);
      resetActionForm();
      setSignaturePath("");
      signaturePathRef.current = "";
      setSignatureOpen(true);
      await loadQueue(true);
    } catch (actionFailure) {
      setActionError(
        actionFailure instanceof Error
          ? actionFailure.message
          : "Unable to complete this Job Card.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const submitFailure = async () => {
    if (!selectedCard) return;
    if (!failureReason.trim()) {
      setActionError("Enter why the visit could not be completed.");
      return;
    }
    const parsedHours = hours.trim() ? Number(hours) : undefined;
    if (
      parsedHours !== undefined &&
      (!Number.isFinite(parsedHours) || parsedHours <= 0 || parsedHours > 100)
    ) {
      setActionError("Hours must be greater than 0 and no more than 100.");
      return;
    }

    setIsSaving(true);
    setActionError("");
    try {
      await apiRequest(
        `/api/service-workflow/job-cards/${selectedCard.id}/fail`,
        {
          method: "POST",
          body: JSON.stringify({
            reason: failureReason.trim(),
            ...(parsedHours === undefined ? {} : { hours: parsedHours }),
            ...(installNotes.trim()
              ? { installNotes: installNotes.trim() }
              : {}),
            stockUsed: selectedStock,
            photos,
          }),
        },
      );
      resetActionForm();
      await refreshCard(selectedCard.id);
    } catch (actionFailure) {
      setActionError(
        actionFailure instanceof Error
          ? actionFailure.message
          : "Unable to record the failed visit.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const appendSignaturePoint = (x: number, y: number, start: boolean) => {
    const scaledX = Math.max(
      0,
      Math.min(360, (x / Math.max(1, signaturePadWidth.current)) * 360),
    );
    const scaledY = Math.max(0, Math.min(180, y));
    const segment = `${start ? "M" : "L"} ${scaledX.toFixed(1)} ${scaledY.toFixed(1)}`;
    const next = `${signaturePathRef.current} ${segment}`.trim();
    signaturePathRef.current = next;
    setSignaturePath(next);
  };

  const signatureResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (event) =>
          appendSignaturePoint(
            event.nativeEvent.locationX,
            event.nativeEvent.locationY,
            true,
          ),
        onPanResponderMove: (event) =>
          appendSignaturePoint(
            event.nativeEvent.locationX,
            event.nativeEvent.locationY,
            false,
          ),
      }),
    [],
  );

  const clearSignature = () => {
    signaturePathRef.current = "";
    setSignaturePath("");
  };

  const saveSignature = async () => {
    if (!selectedCard || !signaturePathRef.current) {
      setActionError("Capture the client signature before saving sign-off.");
      return;
    }
    setIsSaving(true);
    setActionError("");
    try {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="360" viewBox="0 0 360 180"><path d="${signaturePathRef.current}" fill="none" stroke="#111827" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      const encoded = encodeSvg(svg);
      const attachment = await uploadTicketData(
        `job-card-${selectedCard.ticketId}-${selectedCard.cardNumber}-signature.svg`,
        "image/svg+xml",
        encoded.base64,
        encoded.size,
      );
      await apiRequest(
        `/api/service-workflow/job-cards/${selectedCard.id}/signature`,
        {
          method: "POST",
          body: JSON.stringify({ objectPath: attachment.objectPath }),
        },
      );
      setSignatureOpen(false);
      clearSignature();
      await refreshCard(selectedCard.id);
    } catch (signatureError) {
      setActionError(
        signatureError instanceof Error
          ? signatureError.message
          : "Unable to save the client sign-off.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const dismissDetail = () => {
    setSelectedCard(null);
    setActionError("");
    setSignatureOpen(false);
    resetActionForm();
  };

  const labelColor = { color: colors.mutedForeground };
  const cardStyle = {
    backgroundColor: colors.card,
    borderColor: colors.border,
  };
  const actionStyle = { backgroundColor: colors.primary };

  return (
    <View
      style={[
        styles.screen,
        {
          backgroundColor: colors.background,
          paddingTop: Math.max(insets.top, 12),
        },
      ]}
    >
      <View style={styles.header}>
        <View>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>
            {managerMode ? "ADMIN · TEAM OVERVIEW" : "TECHNICIAN"}
          </Text>
          <Text style={[styles.title, { color: colors.foreground }]}>
            {managerMode ? "Service Team" : "My Job Cards"}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh Job Cards"
          onPress={() => void loadQueue(true)}
          style={[styles.iconButton, cardStyle]}
        >
          <Feather name="refresh-cw" size={18} color={colors.primary} />
        </Pressable>
      </View>

      {error ? (
        <Pressable
          onPress={() => void loadQueue(true)}
          style={[
            styles.errorBox,
            { borderColor: colors.destructive, backgroundColor: colors.card },
          ]}
        >
          <Text
            style={{ color: colors.destructive, fontFamily: "Inter_500Medium" }}
          >
            {error}
          </Text>
          <Text style={[styles.helper, labelColor]}>Tap to retry.</Text>
        </Pressable>
      ) : null}
      {!managerMode && stockError ? (
        <View
          style={[
            styles.errorBox,
            { borderColor: colors.destructive, backgroundColor: colors.card },
          ]}
        >
          <Text
            style={{ color: colors.destructive, fontFamily: "Inter_500Medium" }}
          >
            Stock options unavailable: {stockError}
          </Text>
        </View>
      ) : null}

      <ScrollView
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: insets.bottom + 28 },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void loadQueue(true)}
            tintColor={colors.primary}
          />
        }
      >
        {managerMode ? (
          <Text style={[styles.helper, labelColor]}>
            Manager overview: all Service Tickets and their latest Job Card assignments. This view is read-only.
          </Text>
        ) : null}
        {isLoading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 32 }} />
        ) : managerMode && managerWorkflows.length ? (
          managerWorkflows.map((workflow) => {
            const jobCard = workflow.lastJobCard;
            const content = (
              <>
                <View style={styles.cardHeading}>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[styles.cardTitle, { color: colors.foreground }]}
                      numberOfLines={2}
                    >
                      {workflow.subject}
                    </Text>
                    <Text style={[styles.helper, labelColor]}>
                      {workflow.organizationName ?? "Organisation"} · Ticket #{workflow.ticketId}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.status,
                      { color: colors.primary, backgroundColor: colors.background },
                    ]}
                  >
                    {workflow.stage.replace(/_/g, " ")}
                  </Text>
                </View>
                <Text style={[styles.cardText, { color: colors.foreground }]}>
                  {workflow.serviceType.replace(/_/g, " ")}
                  {workflow.softwareStatus
                    ? ` · Software ${workflow.softwareStatus.replace(/_/g, " ")}`
                    : ""}
                </Text>
                <Text style={[styles.helper, labelColor]}>
                  {jobCard
                    ? `JC ${jobCard.cardNumber} · ${jobCard.status.replace(/_/g, " ")} · ${jobCard.fieldAgentName ?? "Unassigned"} · ${formatDate(jobCard.scheduledAt)}`
                    : "No Job Card has been scheduled"}
                </Text>
              </>
            );

            return jobCard ? (
              <Pressable
                key={workflow.ticketId}
                accessibilityRole="button"
                onPress={() => void openCardById(jobCard.id)}
                style={[styles.jobCard, cardStyle]}
              >
                {content}
              </Pressable>
            ) : (
              <View key={workflow.ticketId} style={[styles.jobCard, cardStyle]}>
                {content}
              </View>
            );
          })
        ) : !managerMode && cards.length ? (
          cards.map((card) => (
            <Pressable
              key={card.id}
              accessibilityRole="button"
              onPress={() => void openCard(card)}
              style={[styles.jobCard, cardStyle]}
            >
              <View style={styles.cardHeading}>
                <View style={{ flex: 1 }}>
                  <Text
                    style={[styles.cardTitle, { color: colors.foreground }]}
                    numberOfLines={2}
                  >
                    {card.ticket?.subject ?? `Ticket #${card.ticketId}`}
                  </Text>
                  <Text style={[styles.helper, labelColor]}>
                    {card.ticket?.organizationName ?? "Organisation"} · JC{" "}
                    {card.cardNumber}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.status,
                    {
                      color: colors.primary,
                      backgroundColor: colors.background,
                    },
                  ]}
                >
                  {card.status.replace(/_/g, " ")}
                </Text>
              </View>
              <Text style={[styles.cardText, { color: colors.foreground }]}>
                {[
                  card.reg && `Reg ${card.reg}`,
                  card.fleetNum && `Fleet ${card.fleetNum}`,
                  card.deviceType,
                ]
                  .filter(Boolean)
                  .join(" · ") || "Vehicle and device details"}
              </Text>
              <Text style={[styles.helper, labelColor]}>
                {formatDate(card.scheduledAt)}
              </Text>
            </Pressable>
          ))
        ) : (
          <View style={[styles.emptyCard, cardStyle]}>
            <Feather
              name={managerMode ? "users" : "tool"}
              size={28}
              color={colors.mutedForeground}
            />
            <Text
              style={[
                styles.cardTitle,
                { color: colors.foreground, textAlign: "center" },
              ]}
            >
              {managerMode ? "No Service Tickets" : "No Job Cards assigned"}
            </Text>
            <Text style={[styles.helper, labelColor, { textAlign: "center" }]}>
              {managerMode
                ? "Technical team workflows will appear here."
                : "Job Cards assigned to your technician profile will appear here."}
            </Text>
          </View>
        )}
      </ScrollView>

      <Modal
        visible={Boolean(selectedCard)}
        animationType="slide"
        onRequestClose={dismissDetail}
      >
        <View
          style={[
            styles.modalScreen,
            {
              backgroundColor: colors.background,
              paddingTop: Math.max(insets.top, 16),
            },
          ]}
        >
          <View style={styles.modalHeader}>
            <Pressable
              accessibilityRole="button"
              onPress={dismissDetail}
              style={styles.backButton}
            >
              <Feather name="arrow-left" size={22} color={colors.primary} />
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text style={[styles.eyebrow, { color: colors.primary }]}>
                JOB CARD {selectedCard?.cardNumber}
              </Text>
              <Text
                style={[styles.title, { color: colors.foreground }]}
                numberOfLines={1}
              >
                {selectedCard?.ticket?.subject ??
                  `Ticket #${selectedCard?.ticketId ?? ""}`}
              </Text>
            </View>
          </View>
          {selectedCard ? (
            <ScrollView
              contentContainerStyle={[
                styles.detailContent,
                { paddingBottom: insets.bottom + 28 },
              ]}
            >
              {actionError ? (
                <Text style={[styles.errorText, { color: colors.destructive }]}>
                  {actionError}
                </Text>
              ) : null}
              <View style={[styles.infoCard, cardStyle]}>
                <Text
                  style={[styles.sectionTitle, { color: colors.foreground }]}
                >
                  Visit details
                </Text>
                <Text style={[styles.cardText, { color: colors.foreground }]}>
                  {selectedCard.ticket?.organizationName ?? "Organisation"}
                </Text>
                {selectedCard.ticket?.contactName ? (
                  <Text style={[styles.helper, labelColor]}>
                    Contact: {selectedCard.ticket.contactName}
                  </Text>
                ) : null}
                {selectedCard.ticket?.contactPhone ? (
                  <Text style={[styles.helper, labelColor]}>
                    {selectedCard.ticket.contactPhone}
                  </Text>
                ) : null}
                {selectedCard.ticket?.siteName ? (
                  <Text style={[styles.helper, labelColor]}>
                    {selectedCard.ticket.siteName}
                  </Text>
                ) : null}
                {selectedCard.ticket?.siteAddress ? (
                  <Text style={[styles.helper, labelColor]}>
                    {selectedCard.ticket.siteAddress}
                  </Text>
                ) : null}
                <Text style={[styles.helper, labelColor]}>
                  Scheduled: {formatDate(selectedCard.scheduledAt)}
                </Text>
              </View>

              <View style={[styles.infoCard, cardStyle]}>
                <Text
                  style={[styles.sectionTitle, { color: colors.foreground }]}
                >
                  Vehicle & equipment
                </Text>
                {[
                  ["Registration", selectedCard.reg],
                  ["Fleet number", selectedCard.fleetNum],
                  [
                    "Make / model",
                    [selectedCard.make, selectedCard.model]
                      .filter(Boolean)
                      .join(" ") || null,
                  ],
                  ["Colour", selectedCard.colour],
                  [
                    "Device",
                    [selectedCard.deviceType, selectedCard.deviceId]
                      .filter(Boolean)
                      .join(" · ") || null,
                  ],
                  [
                    "Tracking",
                    [selectedCard.trackingType, selectedCard.trackingImei]
                      .filter(Boolean)
                      .join(" · ") || null,
                  ],
                ]
                  .filter((item): item is [string, string] => Boolean(item[1]))
                  .map(([label, value]) => (
                    <Text key={label} style={[styles.helper, labelColor]}>
                      {label}: {value}
                    </Text>
                  ))}
                {selectedCard.ticket?.description ? (
                  <Text
                    style={[
                      styles.cardText,
                      { color: colors.foreground, marginTop: 8 },
                    ]}
                  >
                    {selectedCard.ticket.description}
                  </Text>
                ) : null}
              </View>

              <View style={[styles.infoCard, cardStyle]}>
                <Text
                  style={[styles.sectionTitle, { color: colors.foreground }]}
                >
                  Visit status
                </Text>
                <Text
                  style={[
                    styles.cardText,
                    { color: colors.primary, textTransform: "capitalize" },
                  ]}
                >
                  {selectedCard.status.replace(/_/g, " ")}
                </Text>
                {selectedCard.installNotes ? (
                  <Text style={[styles.helper, labelColor]}>
                    Notes: {selectedCard.installNotes}
                  </Text>
                ) : null}
                {selectedCard.failureReason ? (
                  <Text style={[styles.helper, { color: colors.destructive }]}>
                    Visit issue: {selectedCard.failureReason}
                  </Text>
                ) : null}
                {!managerMode && selectedCard.status === "assigned" ? (
                  <Pressable
                    disabled={isSaving}
                    onPress={() => void runStart()}
                    style={[styles.primaryButton, actionStyle]}
                  >
                    {isSaving ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <Text style={styles.primaryButtonText}>
                        Start site visit
                      </Text>
                    )}
                  </Pressable>
                ) : null}
                {!managerMode && selectedCard.status === "in_progress" ? (
                  <View style={styles.buttonRow}>
                    <Pressable
                      disabled={isSaving}
                      onPress={() => {
                        setActionError("");
                        setActionMode("complete");
                      }}
                      style={[styles.primaryButton, actionStyle, { flex: 1 }]}
                    >
                      <Text style={styles.primaryButtonText}>
                        Complete visit
                      </Text>
                    </Pressable>
                    <Pressable
                      disabled={isSaving}
                      onPress={() => {
                        setActionError("");
                        setActionMode("fail");
                      }}
                      style={[
                        styles.secondaryButton,
                        { borderColor: colors.destructive, flex: 1 },
                      ]}
                    >
                      <Text
                        style={{
                          color: colors.destructive,
                          fontFamily: "Inter_600SemiBold",
                        }}
                      >
                        Could not complete
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
                {!managerMode && selectedCard.status === "completed" ? (
                  <Pressable
                    disabled={isSaving}
                    onPress={() => {
                      setActionError("");
                      clearSignature();
                      setSignatureOpen(true);
                    }}
                    style={[styles.primaryButton, actionStyle]}
                  >
                    <Text style={styles.primaryButtonText}>
                      Capture client sign-off
                    </Text>
                  </Pressable>
                ) : null}
                {!managerMode && selectedCard.status === "solved" ? (
                  <Text style={[styles.helper, { color: colors.primary }]}>
                    Client sign-off recorded. This Job Card is locked.
                  </Text>
                ) : null}
              </View>
            </ScrollView>
          ) : null}
        </View>
      </Modal>

      <Modal
        visible={!managerMode && actionMode !== null}
        transparent
        animationType="slide"
        onRequestClose={resetActionForm}
      >
        <View style={styles.overlay}>
          <View
            style={[
              styles.formCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
              {actionMode === "complete"
                ? "Complete site visit"
                : "Record an unsuccessful visit"}
            </Text>
            {actionError ? (
              <Text style={[styles.errorText, { color: colors.destructive }]}>
                {actionError}
              </Text>
            ) : null}
            {actionMode === "fail" ? (
              <TextInput
                value={failureReason}
                onChangeText={setFailureReason}
                placeholder="Reason the visit could not be completed"
                placeholderTextColor={colors.mutedForeground}
                style={[
                  styles.input,
                  styles.multiline,
                  { color: colors.foreground, borderColor: colors.border },
                ]}
                multiline
              />
            ) : null}
            <TextInput
              value={hours}
              onChangeText={setHours}
              keyboardType="decimal-pad"
              placeholder={
                actionMode === "complete"
                  ? "Hours worked (required)"
                  : "Hours worked (optional)"
              }
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.input,
                { color: colors.foreground, borderColor: colors.border },
              ]}
            />
            <TextInput
              value={installNotes}
              onChangeText={setInstallNotes}
              placeholder={
                actionMode === "complete"
                  ? "Installation notes (required)"
                  : "Work notes (optional)"
              }
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.input,
                styles.multiline,
                { color: colors.foreground, borderColor: colors.border },
              ]}
              multiline
            />
            <Text style={[styles.label, { color: colors.foreground }]}>
              Stock used
            </Text>
            {availableStock.length ? (
              availableStock.map((item) => {
                const quantity = stockQuantities[item.id] ?? 0;
                return (
                  <View
                    key={item.id}
                    style={[styles.stockRow, { borderColor: colors.border }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[styles.cardText, { color: colors.foreground }]}
                      >
                        {item.name}
                      </Text>
                      <Text style={[styles.helper, labelColor]}>
                        {item.available} {item.unit} available
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove one ${item.name}`}
                      onPress={() =>
                        changeStockQuantity(item.id, -1, item.available)
                      }
                      style={styles.quantityButton}
                    >
                      <Feather name="minus" size={16} color={colors.primary} />
                    </Pressable>
                    <Text
                      style={[
                        styles.quantityText,
                        { color: colors.foreground },
                      ]}
                    >
                      {quantity}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Add one ${item.name}`}
                      onPress={() =>
                        changeStockQuantity(item.id, 1, item.available)
                      }
                      style={styles.quantityButton}
                    >
                      <Feather name="plus" size={16} color={colors.primary} />
                    </Pressable>
                  </View>
                );
              })
            ) : (
              <Text style={[styles.helper, labelColor]}>
                {stockError
                  ? "Stock could not be loaded."
                  : "No stock is currently available in your technician inventory."}
              </Text>
            )}
            {actionMode === "complete" ? (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: noStockUsed }}
                onPress={() => {
                  setNoStockUsed((current) => !current);
                  if (!noStockUsed) setStockQuantities({});
                }}
                style={styles.checkRow}
              >
                <Feather
                  name={noStockUsed ? "check-square" : "square"}
                  size={18}
                  color={colors.primary}
                />
                <Text style={[styles.helper, { color: colors.foreground }]}>
                  No stock used
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              disabled={isUploadingPhotos}
              onPress={() => void addPhotos()}
              style={[styles.secondaryButton, { borderColor: colors.border }]}
            >
              {isUploadingPhotos ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                <Text
                  style={{
                    color: colors.primary,
                    fontFamily: "Inter_600SemiBold",
                  }}
                >
                  Add visit photos ({photos.length})
                </Text>
              )}
            </Pressable>
            {photos.map((photo) => (
              <View key={photo.objectPath} style={styles.photoRow}>
                <Text style={[styles.helper, labelColor]} numberOfLines={1}>
                  {photo.name}
                </Text>
                <Pressable
                  onPress={() =>
                    setPhotos((current) =>
                      current.filter(
                        (item) => item.objectPath !== photo.objectPath,
                      ),
                    )
                  }
                >
                  <Feather
                    name="x-circle"
                    size={18}
                    color={colors.destructive}
                  />
                </Pressable>
              </View>
            ))}
            <View style={styles.buttonRow}>
              <Pressable
                disabled={isSaving || isUploadingPhotos}
                onPress={resetActionForm}
                style={[
                  styles.secondaryButton,
                  { borderColor: colors.border, flex: 1 },
                ]}
              >
                <Text
                  style={{
                    color: colors.mutedForeground,
                    fontFamily: "Inter_600SemiBold",
                  }}
                >
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                disabled={isSaving || isUploadingPhotos}
                onPress={() =>
                  void (actionMode === "complete"
                    ? submitCompletion()
                    : submitFailure())
                }
                style={[styles.primaryButton, actionStyle, { flex: 1 }]}
              >
                {isSaving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.primaryButtonText}>
                    {actionMode === "complete"
                      ? "Complete Job Card"
                      : "Record visit issue"}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={!managerMode && signatureOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setSignatureOpen(false)}
      >
        <View style={styles.overlay}>
          <View
            style={[
              styles.formCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
              Client sign-off
            </Text>
            <Text style={[styles.helper, labelColor]}>
              Ask the client to sign below to lock and finish this Job Card.
            </Text>
            <View
              onLayout={(event) => {
                signaturePadWidth.current = event.nativeEvent.layout.width;
              }}
              {...signatureResponder.panHandlers}
              style={[
                styles.signaturePad,
                { backgroundColor: "#fff", borderColor: colors.border },
              ]}
            >
              <Svg width="100%" height="100%" viewBox="0 0 360 180">
                <Path
                  d={signaturePath}
                  fill="none"
                  stroke="#111827"
                  strokeWidth={3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            </View>
            <View style={styles.buttonRow}>
              <Pressable
                onPress={clearSignature}
                style={[
                  styles.secondaryButton,
                  { borderColor: colors.border, flex: 1 },
                ]}
              >
                <Text
                  style={{
                    color: colors.mutedForeground,
                    fontFamily: "Inter_600SemiBold",
                  }}
                >
                  Clear
                </Text>
              </Pressable>
              <Pressable
                disabled={isSaving || !signaturePath}
                onPress={() => void saveSignature()}
                style={[styles.primaryButton, actionStyle, { flex: 1 }]}
              >
                {isSaving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.primaryButtonText}>Save sign-off</Text>
                )}
              </Pressable>
            </View>
            <Pressable
              disabled={isSaving}
              onPress={() => setSignatureOpen(false)}
              style={styles.closeSignature}
            >
              <Text style={[styles.helper, labelColor]}>Do this later</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 18 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 14,
  },
  eyebrow: { fontFamily: "Inter_700Bold", fontSize: 11, letterSpacing: 1.2 },
  title: { fontFamily: "Inter_700Bold", fontSize: 23, marginTop: 3 },
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  listContent: { gap: 12, paddingTop: 4 },
  jobCard: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 },
  cardHeading: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  cardTitle: { fontFamily: "Inter_700Bold", fontSize: 15 },
  cardText: { fontFamily: "Inter_500Medium", fontSize: 13, lineHeight: 19 },
  helper: { fontFamily: "Inter_400Regular", fontSize: 12, lineHeight: 18 },
  status: {
    textTransform: "capitalize",
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 5,
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    overflow: "hidden",
  },
  emptyCard: {
    minHeight: 190,
    borderRadius: 14,
    borderWidth: 1,
    padding: 20,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  errorBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
    gap: 4,
  },
  modalScreen: { flex: 1, paddingHorizontal: 16 },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingBottom: 12,
  },
  backButton: { width: 38, height: 42, justifyContent: "center" },
  detailContent: { gap: 12 },
  infoCard: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 6 },
  sectionTitle: { fontFamily: "Inter_700Bold", fontSize: 17, marginBottom: 4 },
  primaryButton: {
    minHeight: 46,
    borderRadius: 9,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  primaryButtonText: {
    color: "#fff",
    fontFamily: "Inter_700Bold",
    fontSize: 13,
    textAlign: "center",
  },
  secondaryButton: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  buttonRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    padding: 14,
  },
  formCard: {
    maxHeight: "90%",
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 9,
  },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontFamily: "Inter_400Regular",
    fontSize: 14,
  },
  multiline: { minHeight: 72, textAlignVertical: "top" },
  errorText: { fontFamily: "Inter_500Medium", fontSize: 13, lineHeight: 18 },
  label: { fontFamily: "Inter_600SemiBold", fontSize: 13, marginTop: 4 },
  stockRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 6,
  },
  quantityButton: {
    width: 30,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  quantityText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 13,
    minWidth: 18,
    textAlign: "center",
  },
  checkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
  },
  photoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  signaturePad: {
    height: 180,
    borderWidth: 1,
    borderRadius: 8,
    overflow: "hidden",
  },
  closeSignature: { alignItems: "center", padding: 6 },
});
