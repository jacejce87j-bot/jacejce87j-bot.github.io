import React, { useMemo, useState } from "react";
import {
  Search, Plus, LayoutGrid, Inbox, CalendarDays, BarChart3, Zap, ChevronDown, X,
  Phone, Mail, MapPin, Users, Building2, Clock, Flame, ArrowLeft, Filter, Upload,
  MoreHorizontal, FileText, Send, Menu, CircleCheck, TrendingUp, ArrowRight,
  Settings as SettingsIcon, List as ListIcon, Download, Eye,
} from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line } from "recharts";

type Stage = "Qualified" | "Demo Scheduled" | "Proposal Made" | "Invoice";
type Status = "open" | "won" | "lost";
type View = "search" | "deals" | "leads" | "activities" | "mail" | "insights" | "automations" | "settings";

type Deal = {
  id: number; title: string; org: string; person: string; first: string; last: string;
  value: number; owner: string; days: number; stage: Stage; label: string; close: string;
  industry: string; employees: string; phone: string; email: string; address: string;
  pipeline: string; status: Status; stageDays: number[]; createdBy: string;
  companyType?: "customer" | "prospect"; vehicleCount?: number; originLeadId?: number;
  stockRequirements?: { sku: string; quantity: number }[];
  leadActivityHistory?: { subject: string; at: string; by: string }[];
  history: { from: string; to: string; by: string; at: string; note?: string }[];
  assign: { from: string; to: string; by: string; reason: string; at: string }[];
  notes: string[];
};

const STAGES: Stage[] = ["Qualified", "Demo Scheduled", "Proposal Made", "Invoice"];
const PROB: Record<Stage, number> = { Qualified: 50, "Demo Scheduled": 75, "Proposal Made": 90, Invoice: 95 };
const STAGE_COLOR: Record<Stage, string> = { Qualified: "#1D6FF2", "Demo Scheduled": "#7c3aed", "Proposal Made": "#f59e0b", Invoice: "#2CB46D" };
const STOCK_ITEMS = ["OTLITE", "OTFLEET", "M20", "M32", "M52", "BOXCAM", "SCRN"];

const initialDeals = ([
  { id: 1, title: "Cape Fleet - 50 trackers", org: "Cape Fleet Logistics", person: "Kylie Meyer", first: "Kylie", last: "Meyer", value: 25000, owner: "Damien", days: 3, stage: "Qualified", label: "WARM LEAD", close: "29 Aug 2026", industry: "Logistics", employees: "120", phone: "+27 21 555 0142", email: "kylie@capefleet.example", address: "14 Harbour Rd, Cape Town", pipeline: "Sales Pipeline", status: "open", stageDays: [3, 0, 0, 0], createdBy: "Lance", history: [{ from: "NULL", to: "Qualified", by: "Lance", at: "03 Aug 2026, 09:12 SAST" }], assign: [{ from: "Unassigned", to: "Damien", by: "Lance", reason: "New lead assigned", at: "03 Aug 2026, 09:12 SAST" }], notes: ["Initial enquiry — fleet renewal for Q4."] },
  { id: 2, title: "Depot tracking upgrade", org: "Table Bay Freight", person: "Pieter Botha", first: "Pieter", last: "Botha", value: 20300, owner: "Damien", days: 9, stage: "Qualified", label: "NEW", close: "05 Sep 2026", industry: "Freight", employees: "85", phone: "+27 21 555 0133", email: "pieter@tablebay.example", address: "5 Foreshore, Cape Town", pipeline: "Sales Pipeline", status: "open", stageDays: [9, 0, 0, 0], createdBy: "Lance", history: [{ from: "NULL", to: "Qualified", by: "Lance", at: "01 Aug 2026, 08:40 SAST" }], assign: [{ from: "Unassigned", to: "Damien", by: "Lance", reason: "Territory: Western Cape", at: "01 Aug 2026, 08:40 SAST" }], notes: [] },
  { id: 3, title: "Cold-chain monitoring", org: "Harbor Cold Chain", person: "Sarah Naidoo", first: "Sarah", last: "Naidoo", value: 15000, owner: "Mia", days: 2, stage: "Qualified", label: "WARM LEAD", close: "12 Sep 2026", industry: "Cold Chain", employees: "64", phone: "+27 21 555 0119", email: "sarah@harborcold.example", address: "22 Marine Dr, Paarden Eiland", pipeline: "Sales Pipeline", status: "open", stageDays: [2, 0, 0, 0], createdBy: "Lance", history: [{ from: "NULL", to: "Qualified", by: "Lance", at: "06 Aug 2026, 10:05 SAST" }], assign: [{ from: "Unassigned", to: "Mia", by: "Lance", reason: "Cold-chain specialist", at: "06 Aug 2026, 10:05 SAST" }], notes: [] },
  { id: 4, title: "Route optimisation pilot", org: "Kalahari Distribution", person: "Ayesha Khan", first: "Ayesha", last: "Khan", value: 30000, owner: "Mia", days: 4, stage: "Demo Scheduled", label: "HOT", close: "28 Aug 2026", industry: "Distribution", employees: "210", phone: "+27 11 555 0164", email: "ayesha@kalahari.example", address: "31 Industrial Rd, Johannesburg", pipeline: "Sales Pipeline", status: "open", stageDays: [4, 4, 0, 0], createdBy: "Lance", history: [{ from: "NULL", to: "Qualified", by: "Lance", at: "30 Jul 2026, 10:15 SAST" }, { from: "Qualified", to: "Demo Scheduled", by: "Lance", at: "03 Aug 2026, 14:02 SAST" }], assign: [{ from: "Unassigned", to: "Mia", by: "Lance", reason: "Gauteng territory", at: "30 Jul 2026, 10:15 SAST" }], notes: [] },
  { id: 5, title: "Warehouse telematics", org: "Orion Warehousing Co.", person: "Thabo Mokoena", first: "Thabo", last: "Mokoena", value: 27400, owner: "Damien", days: 8, stage: "Demo Scheduled", label: "WARM LEAD", close: "02 Sep 2026", industry: "Warehousing", employees: "150", phone: "+27 31 555 0177", email: "thabo@orionware.example", address: "9 Springfield Park, Durban", pipeline: "Sales Pipeline", status: "open", stageDays: [6, 8, 0, 0], createdBy: "Lance", history: [{ from: "NULL", to: "Qualified", by: "Lance", at: "27 Jul 2026, 09:30 SAST" }, { from: "Qualified", to: "Demo Scheduled", by: "Lance", at: "02 Aug 2026, 09:45 SAST" }], assign: [{ from: "Unassigned", to: "Damien", by: "Lance", reason: "New lead assigned", at: "27 Jul 2026, 09:30 SAST" }], notes: ["Demo updated — depot walkthrough booked."] },
  { id: 6, title: "Fleet safety package", org: "Atlantic Transport", person: "Johan van Wyk", first: "Johan", last: "van Wyk", value: 23000, owner: "Damien", days: 5, stage: "Demo Scheduled", label: "HOT", close: "20 Aug 2026", industry: "Transport", employees: "180", phone: "+27 21 555 0188", email: "johan@atlantic.example", address: "8 Dock Rd, Cape Town", pipeline: "Sales Pipeline", status: "open", stageDays: [5, 5, 0, 0], createdBy: "Lance", history: [{ from: "NULL", to: "Qualified", by: "Lance", at: "20 Jul 2026, 08:10 SAST" }, { from: "Qualified", to: "Demo Scheduled", by: "Lance", at: "25 Jul 2026, 13:00 SAST" }], assign: [{ from: "Unassigned", to: "Damien", by: "Lance", reason: "Existing relationship", at: "20 Jul 2026, 08:10 SAST" }], notes: ["Invoice drafted for safety package."] },
  { id: 7, title: "Refrigerated fleet expansion", org: "Harbor Cold Chain", person: "Sarah Naidoo", first: "Sarah", last: "Naidoo", value: 60000, owner: "Mia", days: 3, stage: "Proposal Made", label: "WARM LEAD", close: "25 Aug 2026", industry: "Cold Chain", employees: "64", phone: "+27 21 555 0119", email: "sarah@harborcold.example", address: "22 Marine Dr, Paarden Eiland", pipeline: "Customer Success pipeline", status: "open", stageDays: [4, 6, 3, 0], createdBy: "Lance", history: [{ from: "NULL", to: "Qualified", by: "Lance", at: "22 Jul 2026, 09:00 SAST" }, { from: "Qualified", to: "Demo Scheduled", by: "Lance", at: "26 Jul 2026, 11:00 SAST" }, { from: "Demo Scheduled", to: "Proposal Made", by: "Lance", at: "02 Aug 2026, 15:10 SAST" }], assign: [{ from: "Unassigned", to: "Mia", by: "Lance", reason: "Cold-chain specialist", at: "22 Jul 2026, 09:00 SAST" }], notes: [] },
  { id: 8, title: "National delivery rollout", org: "Cape Fleet Logistics", person: "Kylie Meyer", first: "Kylie", last: "Meyer", value: 59700, owner: "Damien", days: 2, stage: "Proposal Made", label: "HOT", close: "30 Aug 2026", industry: "Logistics", employees: "120", phone: "+27 21 555 0142", email: "kylie@capefleet.example", address: "14 Harbour Rd, Cape Town", pipeline: "Sales Pipeline", status: "open", stageDays: [3, 5, 2, 0], createdBy: "Lance", history: [{ from: "NULL", to: "Qualified", by: "Lance", at: "24 Jul 2026, 08:45 SAST" }, { from: "Qualified", to: "Demo Scheduled", by: "Lance", at: "27 Jul 2026, 10:20 SAST" }, { from: "Demo Scheduled", to: "Proposal Made", by: "Lance", at: "04 Aug 2026, 09:15 SAST" }], assign: [{ from: "Unassigned", to: "Damien", by: "Lance", reason: "Existing relationship", at: "24 Jul 2026, 08:45 SAST" }], notes: [] },
  { id: 9, title: "Cross-dock automation", org: "Kalahari Distribution", person: "Ayesha Khan", first: "Ayesha", last: "Khan", value: 50000, owner: "Mia", days: 4, stage: "Proposal Made", label: "WARM LEAD", close: "18 Aug 2026", industry: "Distribution", employees: "210", phone: "+27 11 555 0164", email: "ayesha@kalahari.example", address: "31 Industrial Rd, Johannesburg", pipeline: "Customer Success pipeline", status: "open", stageDays: [4, 6, 4, 0], createdBy: "Lance", history: [{ from: "NULL", to: "Qualified", by: "Lance", at: "18 Jul 2026, 09:20 SAST" }, { from: "Qualified", to: "Demo Scheduled", by: "Lance", at: "22 Jul 2026, 12:10 SAST" }, { from: "Demo Scheduled", to: "Proposal Made", by: "Lance", at: "02 Aug 2026, 10:00 SAST" }], assign: [{ from: "Unassigned", to: "Mia", by: "Lance", reason: "Gauteng territory", at: "18 Jul 2026, 09:20 SAST" }], notes: [] },
  { id: 10, title: "Contract renewal — 3 years", org: "Table Bay Freight", person: "Pieter Botha", first: "Pieter", last: "Botha", value: 70000, owner: "Damien", days: 11, stage: "Invoice", label: "HOT", close: "15 Aug 2026", industry: "Freight", employees: "85", phone: "+27 21 555 0133", email: "pieter@tablebay.example", address: "5 Foreshore, Cape Town", pipeline: "Sales Pipeline", status: "open", stageDays: [5, 7, 4, 11], createdBy: "Lance", history: [{ from: "NULL", to: "Qualified", by: "Lance", at: "15 Jul 2026, 09:00 SAST" }, { from: "Qualified", to: "Demo Scheduled", by: "Lance", at: "20 Jul 2026, 10:00 SAST" }, { from: "Demo Scheduled", to: "Proposal Made", by: "Lance", at: "27 Jul 2026, 14:30 SAST" }, { from: "Proposal Made", to: "Invoice", by: "Lance", at: "31 Jul 2026, 09:00 SAST" }], assign: [{ from: "Unassigned", to: "Damien", by: "Lance", reason: "New lead assigned", at: "15 Jul 2026, 09:00 SAST" }], notes: ["Negotiating term length and service level."] },
  { id: 11, title: "Port shuttle service", org: "Harbor Cold Chain", person: "Sarah Naidoo", first: "Sarah", last: "Naidoo", value: 60000, owner: "Damien", days: 1, stage: "Invoice", label: "HOT", close: "12 Aug 2026", industry: "Cold Chain", employees: "64", phone: "+27 21 555 0119", email: "sarah@harborcold.example", address: "22 Marine Dr, Paarden Eiland", pipeline: "Sales Pipeline", status: "open", stageDays: [3, 4, 6, 1], createdBy: "Lance", history: [{ from: "NULL", to: "Qualified", by: "Lance", at: "19 Jul 2026, 08:30 SAST" }, { from: "Qualified", to: "Demo Scheduled", by: "Lance", at: "22 Jul 2026, 09:40 SAST" }, { from: "Demo Scheduled", to: "Proposal Made", by: "Lance", at: "28 Jul 2026, 13:20 SAST" }, { from: "Proposal Made", to: "Invoice", by: "Lance", at: "05 Aug 2026, 10:00 SAST" }], assign: [{ from: "Unassigned", to: "Damien", by: "Lance", reason: "Existing relationship", at: "19 Jul 2026, 08:30 SAST" }], notes: [] },
  { id: 12, title: "Cross-border haulage contract", org: "Atlantic Transport", person: "Johan van Wyk", first: "Johan", last: "van Wyk", value: 45600, owner: "Damien", days: 6, stage: "Invoice", label: "WARM LEAD", close: "18 Aug 2026", industry: "Transport", employees: "180", phone: "+27 21 555 0188", email: "johan@atlantic.example", address: "8 Dock Rd, Cape Town", pipeline: "Sales Pipeline", status: "open", stageDays: [5, 7, 3, 6], createdBy: "Lance", history: [{ from: "NULL", to: "Qualified", by: "Lance", at: "18 Jul 2026, 09:00 SAST" }, { from: "Qualified", to: "Demo Scheduled", by: "Lance", at: "22 Jul 2026, 10:00 SAST" }, { from: "Demo Scheduled", to: "Proposal Made", by: "Lance", at: "29 Jul 2026, 11:00 SAST" }, { from: "Proposal Made", to: "Invoice", by: "Lance", at: "03 Aug 2026, 09:00 SAST" }], assign: [{ from: "Unassigned", to: "Damien", by: "Lance", reason: "Existing relationship", at: "18 Jul 2026, 09:00 SAST" }], notes: [] },
] satisfies Deal[]).map((deal, index) => ({
  ...deal,
  companyType: "customer" as const,
  vehicleCount: [50, 20, 12, 35, 18, 50, 60, 75, 40, 35, 24, 50][index],
  stockRequirements: [{ sku: index % 2 === 0 ? "OTLITE" : "M32", quantity: index % 2 === 0 ? 1 : 2 }],
}));

type Lead = { id: number; title: string; labels: string; source: string; created: string; person: string; first: string; last: string; org: string; industry: string; owner: string; phone: string; cellphone?: string; landline?: string; email: string; value: number; vehicleCountEstimate?: number; notes?: string; activityHistory?: { subject: string; at: string; by: string }[]; converted?: boolean };
const initialLeads: Lead[] = [
  { id: 101, title: "Fleet tracking enquiry", labels: "WARM LEAD", source: "Website", created: "05 Aug 2026", person: "Naledi Dube", first: "Naledi", last: "Dube", org: "Sunrise Couriers", industry: "Logistics", owner: "Damien", phone: "+27 21 555 0191", email: "naledi@sunrise.example", value: 28000 },
  { id: 102, title: "Cold storage expansion", labels: "NEW", source: "Referral", created: "04 Aug 2026", person: "Mark Petersen", first: "Mark", last: "Petersen", org: "Frostline Foods", industry: "Cold Chain", owner: "Mia", phone: "+27 21 555 0192", email: "mark@frostline.example", value: 42000 },
  { id: 103, title: "Intercity shuttle tender", labels: "HOT", source: "LinkedIn", created: "03 Aug 2026", person: "Lerato Mokoena", first: "Lerato", last: "Mokoena", org: "Highveld Shuttles", industry: "Transport", owner: "Damien", phone: "+27 11 555 0193", email: "lerato@highveld.example", value: 36000 },
  { id: 104, title: "Depot security upgrade", labels: "NEW", source: "Website", created: "02 Aug 2026", person: "Andre Steyn", first: "Andre", last: "Steyn", org: "West Coast Warehousing", industry: "Warehousing", owner: "Mia", phone: "+27 21 555 0194", email: "andre@westcoast.example", value: 19000 },
  { id: 105, title: "Last-mile delivery pilot", labels: "WARM LEAD", source: "Event", created: "01 Aug 2026", person: "Fatima Adams", first: "Fatima", last: "Adams", org: "City Parcel Co.", industry: "Distribution", owner: "Damien", phone: "+27 21 555 0195", email: "fatima@cityparcel.example", value: 24000 },
].map((lead, index) => ({
  ...lead,
  cellphone: lead.phone,
  landline: `021 555 01${String(40 + index).slice(-2)}`,
  vehicleCountEstimate: [50, 24, 32, 18, 12][index],
  activityHistory: [{ subject: "Lead created" , at: `${lead.created}, 09:00 SAST`, by: lead.owner }],
}));

const initialActivities = [
  { id: 1, subject: "Lunch with Kylie — Cape Fleet", deal: "Cape Fleet - 50 trackers", contact: "Kylie Meyer", due: "Thu 06 Aug · 12:30", day: "Thu 06", done: false, type: "Lunch", color: "#F59E0B" },
  { id: 2, subject: "Send email — proposal follow-up", deal: "Fleet safety package", contact: "Johan van Wyk", due: "Thu 06 Aug · 09:00", day: "Thu 06", done: true, type: "Email", color: "#1D6FF2" },
  { id: 3, subject: "Meeting with Kylie — scope review", deal: "Route optimisation pilot", contact: "Ayesha Khan", due: "Sat 08 Aug · 10:00", day: "Sat 08", done: false, type: "Meeting", color: "#2CB46D" },
  { id: 4, subject: "Demo call — cold-chain monitoring", deal: "Cold-chain monitoring", contact: "Sarah Naidoo", due: "Mon 10 Aug · 14:00", day: "Mon 10", done: false, type: "Demo call", color: "#7c3aed" },
  { id: 5, subject: "Call Pieter — renewal terms", deal: "Contract renewal — 3 years", contact: "Pieter Botha", due: "Tue 11 Aug · 11:00", day: "Tue 11", done: false, type: "Call", color: "#E74C3C" },
];

const rand = (n: number) => "R " + Math.round(n).toLocaleString("en-ZA");
const fmtDate = () => "07 Aug 2026, 10:24 SAST";

function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  const colors: Record<string, string> = { Damien: "#1D6FF2", Mia: "#db2777", Lance: "#0f766e", Kylie: "#ea580c", Sarah: "#7c3aed", Pieter: "#0891b2", Johan: "#b45309", Ayesha: "#16a34a", Thabo: "#475569" };
  const bg = colors[name] || "#6B7280";
  return <span title={name} style={{ width: size, height: size, background: bg, fontSize: size * 0.42 }} className="rounded-full text-white font-bold inline-flex items-center justify-center shrink-0">{name.slice(0, 1)}</span>;
}
function LabelPill({ label }: { label: string }) {
  const cls = label === "HOT" ? "bg-[#FDECEA] text-[#C0392B]" : label === "NEW" ? "bg-[#EAF2FF] text-[#1D6FF2]" : "bg-[#FEF3C7] text-[#92400E]";
  return <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${cls}`}>{label}</span>;
}

export default function App() {
  const [view, setView] = useState<View>("deals");
  const [deals, setDeals] = useState<Deal[]>(initialDeals);
  const [leads, setLeads] = useState<Lead[]>(initialLeads);
  const [activities, setActivities] = useState(initialActivities);
  const [search, setSearch] = useState("");
  const [pipeline, setPipeline] = useState("Sales Pipeline");
  const [pipelineView, setPipelineView] = useState<"pipeline" | "list">("pipeline");
  const [statusFilter, setStatusFilter] = useState("All open");
  const [selectedDealId, setSelectedDealId] = useState<number | null>(null);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showAddLead, setShowAddLead] = useState(false);
  const [showMobileNav, setShowMobileNav] = useState(false);
  const [dragId, setDragId] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [listFilter, setListFilter] = useState("All open");
  const [selectedRows, setSelectedRows] = useState<number[]>([]);
  const [showBulkEdit, setShowBulkEdit] = useState(false);
  const [bulkStage, setBulkStage] = useState<Stage | "">("");
  const [bulkOwner, setBulkOwner] = useState("");
  const [bulkValue, setBulkValue] = useState("");
  const [bulkReason, setBulkReason] = useState("");
  const [newLead, setNewLead] = useState({ company: "", person: "", cellphone: "", landline: "", email: "", source: "", vehicleCountEstimate: "", notes: "" });
  const [leadToDealId, setLeadToDealId] = useState<number | null>(null);
  const [detailTab, setDetailTab] = useState("Notes");
  const [detailHistoryFilter, setDetailHistoryFilter] = useState("All");
  const [noteText, setNoteText] = useState("");
  const [activeAutomation, setActiveAutomation] = useState(1);
  const [autoOn, setAutoOn] = useState<Record<number, boolean>>({ 1: true, 2: true, 3: false });
  const [newDeal, setNewDeal] = useState({ person: "", companyType: "customer" as "customer" | "prospect", org: "", title: "", value: "25000", pipeline: "Sales Pipeline", stage: "Qualified" as Stage, label: "WARM LEAD", prob: "50", close: "2026-08-29", vehicleCount: "", stockRequirements: [{ sku: "", quantity: "" }] });
  const [leadFilter, setLeadFilter] = useState("All leads");
  const [mailTab, setMailTab] = useState("Inbox");

  const showToast = (t: string) => { setToast(t); setTimeout(() => setToast(""), 3200); };
  const selectedDeal = deals.find(d => d.id === selectedDealId) || null;

  const visibleDeals = useMemo(() => deals.filter(d => d.pipeline === pipeline && (search.trim() === "" || (d.title + d.org + d.person).toLowerCase().includes(search.toLowerCase()))), [deals, pipeline, search]);
  const openDeals = visibleDeals.filter(d => d.status === "open");
  const total = openDeals.reduce((s, d) => s + d.value, 0);
  const weighted = openDeals.reduce((s, d) => s + d.value * (PROB[d.stage] / 100), 0);
  const wonCount = deals.filter(d => d.status === "won").length;

  const moveDeal = (id: number, stage: Stage) => {
    const deal = deals.find((item) => item.id === id);
    if (!deal || deal.stage === stage) return;
    const reason = STAGES.indexOf(stage) < STAGES.indexOf(deal.stage)
      ? window.prompt(`Reason required for ${deal.stage} → ${stage}:`, "")
      : "";
    if (STAGES.indexOf(stage) < STAGES.indexOf(deal.stage) && !reason?.trim()) return;
    setDeals(prev => prev.map(d => {
      if (d.id !== id || d.stage === stage) return d;
      const from = d.stage; const idx = STAGES.indexOf(stage);
      const stageDays = [...d.stageDays]; stageDays[idx] = d.days;
      return { ...d, stage, stageDays, history: [...d.history, { from, to: stage, by: "Lance", at: fmtDate(), ...(reason?.trim() ? { note: reason.trim() } : {}) }] };
    }));
    showToast("Deal moved — Stage History written");
  };
  const endDeal = (id: number, status: Status) => {
    const deal = deals.find((item) => item.id === id);
    if (!deal || deal.status !== "open") return;
    setDeals(prev => prev.map(d => d.id === id ? {
      ...d,
      status,
      companyType: status === "won" ? "customer" : d.companyType,
      history: [...d.history, { from: d.stage, to: status === "won" ? "Won" : "Lost", by: "Lance", at: fmtDate() }],
    } : d));
    if (status === "won" && deal.companyType === "prospect") {
      setLeads(prev => prev.map(lead => lead.org === deal.org ? { ...lead, converted: true } : lead));
    }
    showToast(status === "won"
      ? deal.companyType === "prospect"
        ? `Deal Won — Customer created — ${deal.org} is now a Customer`
        : `Deal Won — ${deal.org} remains linked to its existing Customer`
      : "Deal marked as Lost — no customer created");
  };
  const deleteDeal = (id: number) => { setDeals(prev => prev.filter(d => d.id !== id)); showToast("Deal deleted"); };

  const convertLead = (lead: Lead) => {
    setLeadToDealId(lead.id);
    setNewDeal({
      person: lead.person,
      companyType: "prospect",
      org: lead.org,
      title: lead.title,
      value: String(lead.value),
      pipeline: "Sales Pipeline",
      stage: "Qualified",
      label: lead.labels,
      prob: String(PROB.Qualified),
      close: "2026-09-12",
      vehicleCount: lead.vehicleCountEstimate === undefined ? "" : String(lead.vehicleCountEstimate),
      stockRequirements: [{ sku: "", quantity: "" }],
    });
    setSelectedLead(null);
    setShowAdd(true);
  };

  const addDeal = () => {
    const requirements = newDeal.stockRequirements
      .filter((row) => row.sku && Number.isInteger(Number(row.quantity)) && Number(row.quantity) > 0)
      .map((row) => ({ sku: row.sku, quantity: Number(row.quantity) }));
    if (!newDeal.title.trim() || !newDeal.org || !Number.isInteger(Number(newDeal.vehicleCount)) || Number(newDeal.vehicleCount) < 0 || !requirements.length) {
      showToast("Choose a company, enter vehicle count, and add at least one stock requirement");
      return;
    }
    const id = Math.max(...deals.map(d => d.id), 0) + 1;
    const parts = newDeal.person.trim().split(" ");
    const sourceLead = leads.find((lead) => lead.id === leadToDealId);
    const companyLeads = newDeal.companyType === "prospect" ? leads.filter((lead) => lead.org === newDeal.org) : [];
    const deal: Deal = {
      id, title: newDeal.title, org: newDeal.org, person: newDeal.person || "—", first: parts[0] || "—", last: parts.slice(1).join(" ") || "—",
      value: Number(newDeal.value) || 0, owner: "Damien", days: 0, stage: newDeal.stage, label: newDeal.label, close: newDeal.close,
      industry: sourceLead?.industry ?? "—", employees: "—", phone: sourceLead?.cellphone ?? sourceLead?.phone ?? "—",
      email: sourceLead?.email ?? "—", address: "—", pipeline: newDeal.pipeline, status: "open", stageDays: [0, 0, 0, 0],
      createdBy: "Lance", companyType: newDeal.companyType, vehicleCount: Number(newDeal.vehicleCount),
      ...(sourceLead ? { originLeadId: sourceLead.id } : {}),
      ...(companyLeads.length ? { leadActivityHistory: companyLeads.flatMap((lead) => lead.activityHistory ?? []) } : {}),
      stockRequirements: requirements, history: [{ from: "NULL", to: newDeal.stage, by: "Lance", at: fmtDate(), ...(sourceLead ? { note: `Deal created from Lead ${sourceLead.id}; Lead activity history linked.` } : {}) }],
      assign: [{ from: "Unassigned", to: "Damien", by: "Lance", reason: "New deal created", at: fmtDate() }],
      notes: sourceLead?.notes ? [sourceLead.notes] : [],
    };
    setDeals(p => [deal, ...p]); setShowAdd(false); setPipeline(newDeal.pipeline); setView("deals"); setPipelineView("pipeline");
    showToast(sourceLead
      ? "Deal created — Lead remains a prospect; history linked. Customer is created only on Won."
      : "Deal created — stock on hand unchanged");
    setLeadToDealId(null);
  };

  const addLead = () => {
    const personParts = newLead.person.trim().split(/\s+/);
    if (!newLead.company.trim() || !newLead.person.trim()) {
      showToast("Company and contact person are required");
      return;
    }
    const lead: Lead = {
      id: Math.max(...leads.map((item) => item.id), 100) + 1,
      title: `${newLead.company.trim()} enquiry`,
      labels: "NEW",
      source: newLead.source.trim() || "Other",
      created: "07 Aug 2026",
      person: newLead.person.trim(),
      first: personParts[0] ?? "",
      last: personParts.slice(1).join(" "),
      org: newLead.company.trim(),
      industry: "—",
      owner: "Lance",
      phone: newLead.cellphone.trim(),
      cellphone: newLead.cellphone.trim(),
      landline: newLead.landline.trim(),
      email: newLead.email.trim(),
      value: 0,
      ...(newLead.vehicleCountEstimate.trim() ? { vehicleCountEstimate: Number(newLead.vehicleCountEstimate) } : {}),
      ...(newLead.notes.trim() ? { notes: newLead.notes.trim() } : {}),
      activityHistory: [{ subject: "Lead created", at: fmtDate(), by: "Lance" }],
    };
    setLeads((current) => [lead, ...current]);
    setNewLead({ company: "", person: "", cellphone: "", landline: "", email: "", source: "", vehicleCountEstimate: "", notes: "" });
    setShowAddLead(false);
    showToast("Lead created — Customer Lead company, not a customer");
  };

  const applyBulkEdit = () => {
    const hasValue = bulkValue.trim() !== "";
    const value = Number(bulkValue);
    if (!selectedRows.length || (!bulkStage && !bulkOwner && !hasValue)) {
      showToast("Choose an owner, value, or stage to update");
      return;
    }
    if (hasValue && (!Number.isFinite(value) || value < 0)) {
      showToast("Enter a valid non-negative deal value");
      return;
    }
    const selected = deals.filter((deal) => selectedRows.includes(deal.id));
    if (bulkStage && selected.some((deal) => deal.status !== "open")) {
      showToast("Closed deals must be reopened individually before changing stage");
      return;
    }
    const hasOwnerChange = Boolean(bulkOwner && selected.some((deal) => deal.owner !== bulkOwner));
    const hasBackwardStageChange = Boolean(bulkStage && selected.some((deal) => STAGES.indexOf(bulkStage) < STAGES.indexOf(deal.stage)));
    if ((hasOwnerChange || hasBackwardStageChange) && !bulkReason.trim()) {
      showToast("Add a reason for owner changes or backward stage moves");
      return;
    }
    setDeals((current) => current.map((deal) => {
      if (!selectedRows.includes(deal.id)) return deal;
      const ownerChanged = Boolean(bulkOwner && deal.owner !== bulkOwner);
      const stageChanged = Boolean(bulkStage && deal.stage !== bulkStage);
      const nextHistory = stageChanged
        ? [...deal.history, { from: deal.stage, to: bulkStage, by: "Lance", at: fmtDate(), ...(bulkReason.trim() ? { note: bulkReason.trim() } : {}) }]
        : deal.history;
      const nextAssignments = ownerChanged
        ? [...deal.assign, { from: deal.owner, to: bulkOwner, by: "Lance", reason: bulkReason.trim(), at: fmtDate() }]
        : deal.assign;
      const nextStageDays = [...deal.stageDays];
      if (stageChanged && bulkStage) nextStageDays[STAGES.indexOf(bulkStage)] = deal.days;
      return {
        ...deal,
        ...(stageChanged && bulkStage ? { stage: bulkStage, stageDays: nextStageDays } : {}),
        ...(ownerChanged ? { owner: bulkOwner } : {}),
        ...(hasValue ? { value } : {}),
        history: nextHistory,
        assign: nextAssignments,
      };
    }));
    setSelectedRows([]);
    setShowBulkEdit(false);
    setBulkStage("");
    setBulkOwner("");
    setBulkValue("");
    setBulkReason("");
    showToast(`Bulk update applied — ${hasOwnerChange ? "Assignment History" : "no owner change"} and ${bulkStage ? "Stage History" : "no stage change"} recorded`);
  };

  const nav: { id: View; label: string; icon: React.ReactNode }[] = [
    { id: "search", label: "Search", icon: <Search size={18} /> },
    { id: "deals", label: "Deals", icon: <LayoutGrid size={18} /> },
    { id: "leads", label: "Leads Inbox", icon: <Inbox size={18} /> },
    { id: "activities", label: "Activities", icon: <CalendarDays size={18} /> },
    { id: "mail", label: "Mail", icon: <Mail size={18} /> },
    { id: "insights", label: "Insights", icon: <BarChart3 size={18} /> },
    { id: "automations", label: "Automations", icon: <Zap size={18} /> },
  ];

  const listDeals = deals.filter(d => {
    if (listFilter === "All open") return d.status === "open";
    if (listFilter === "All won") return d.status === "won";
    if (listFilter === "All lost") return d.status === "lost";
    if (listFilter === "Rotting deals") return d.status === "open" && d.days > 7;
    if (listFilter === "More than 3 months old") return d.days > 90;
    return true;
  });

  const openDeal = (d: Deal) => { setSelectedDealId(d.id); setDetailTab("Notes"); setShowMobileNav(false); };
  const go = (v: View) => { setView(v); setShowMobileNav(false); };
  const filteredLeads = leads.filter(l => leadFilter === "All leads" || l.labels === leadFilter);
  const existingOrganizations = [...new Set(deals.filter((deal) => deal.companyType !== "prospect").map((deal) => deal.org))];
  const customerLeadCompanies = [...new Set(leads.filter((lead) => !lead.converted).map((lead) => lead.org))];

  return (
    <div data-safe-area-inset-root style={{ boxSizing: "border-box", paddingTop: "var(--safe-area-inset-top)", minHeight: "100vh", background: "var(--bg)" }} className="overflow-x-clip">
      {/* TOP BAR */}
      <header data-safe-area-sticky-top style={{ top: "var(--safe-area-inset-top)" }} className="sticky z-30 bg-white border-b border-[#E5E5E5]">
        <div className="flex items-center gap-2 sm:gap-3 px-3 sm:px-4 h-[56px]">
          <button onClick={() => setShowMobileNav(true)} className="lg:hidden p-2 -ml-1 rounded-lg hover:bg-slate-100" aria-label="Open navigation"><Menu size={20} /></button>
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-md bg-[#1D6FF2] text-white font-extrabold grid place-items-center text-lg">P</span>
            <span className="font-bold text-[15px] hidden sm:block text-[#262A33]">Pipedrive-style</span>
          </div>
          <div className="flex-1" />
          <button onClick={() => go("search")} className="hidden sm:flex items-center gap-2 text-[13px] text-[#6B7280] bg-[#F7F7F7] border border-[#E5E5E5] rounded-lg px-3 h-9 w-[240px]"><Search size={15} /> Search</button>
          <button onClick={() => { setLeadToDealId(null); setShowAdd(true); }} className="flex items-center gap-1.5 bg-[#2CB46D] hover:bg-[#259e5f] text-white text-[13px] font-bold px-3.5 h-9 rounded-lg"><Plus size={16} /><span className="hidden sm:inline">Add Deal</span><span className="sm:hidden">Deal</span></button>
          <div className="flex items-center gap-2 pl-1">
            <Avatar name="Lance" size={30} />
            <span className="hidden md:block text-[12px] font-semibold leading-tight [overflow-wrap:anywhere]">test@test.com</span>
          </div>
        </div>
      </header>

      <div className="flex items-start">
        {/* SIDEBAR desktop */}
        <aside className="hidden lg:block w-[208px] shrink-0 sticky top-[56px] h-[calc(100vh-56px)] bg-white border-r border-[#E5E5E5] p-3 overflow-y-auto">
          <nav className="space-y-1">
            {nav.map(n => (
              <button key={n.id} onClick={() => go(n.id)} className={`w-full flex items-center gap-3 px-3 h-10 rounded-r-lg text-[14px] font-semibold text-left relative ${view === n.id || (view === "deals" && n.id === "deals") ? "bg-[#EAF2FF] text-[#1D6FF2]" : "text-[#262A33] hover:bg-[#F7F7F7]"}`}>
                {view === n.id && <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-[#1D6FF2] rounded-full" />}
                {n.icon}{n.label}
                {n.id === "leads" && <span className="ml-auto text-[11px] font-bold bg-[#EAF2FF] text-[#1D6FF2] px-1.5 py-0.5 rounded-full">{leads.length}</span>}
              </button>
            ))}
          </nav>
          <div className="mt-auto pt-6">
            <button onClick={() => go("settings")} className={`w-full flex items-center gap-3 px-3 h-10 rounded-r-lg text-[14px] font-semibold text-left relative ${view === "settings" ? "bg-[#EAF2FF] text-[#1D6FF2]" : "text-[#262A33] hover:bg-[#F7F7F7]"}`}>
              {view === "settings" && <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-[#1D6FF2] rounded-full" />}
              <SettingsIcon size={18} /> Settings
            </button>
            <div className="mt-4 px-3 text-[12px] text-[#6B7280] leading-relaxed">SAST · ZAR<br />Fictional Orion customers only.</div>
          </div>
        </aside>

        {/* MOBILE NAV */}
        {showMobileNav && (
          <div className="fixed inset-0 z-50 overflow-y-auto pt-[max(1rem,var(--safe-area-inset-top))] pb-6 bg-black/40 lg:hidden" onClick={() => setShowMobileNav(false)}>
            <div className="min-h-full flex items-start justify-start" onClick={e => e.stopPropagation()}>
              <div className="bg-white w-[260px] min-h-[70vh] rounded-r-2xl p-4 shadow-xl">
                <div className="flex justify-between items-center mb-4"><span className="font-bold">Pipedrive-style</span><button onClick={() => setShowMobileNav(false)} className="p-2" aria-label="Close navigation"><X size={18} /></button></div>
                {[...nav, { id: "settings" as View, label: "Settings", icon: <SettingsIcon size={18} /> }].map(n => <button key={n.id} onClick={() => go(n.id)} className={`w-full flex gap-3 px-3 h-11 rounded-lg font-semibold text-left ${view === n.id ? "bg-[#EAF2FF] text-[#1D6FF2]" : ""}`}>{n.icon}{n.label}</button>)}
              </div>
            </div>
          </div>
        )}

        {/* MAIN */}
        <main className="flex-1 min-w-0 p-3 sm:p-5 lg:p-6 max-w-[1500px]">
          <h1 className="sr-only">{view === "deals" ? "Deals" : view === "leads" ? "Leads Inbox" : view === "activities" ? "Activities" : view === "insights" ? "Insights" : view === "automations" ? "Automations" : view === "mail" ? "Mail" : view === "search" ? "Search" : "Settings"}</h1>

          {view === "search" && (
            <section>
              <h2 className="text-[26px] font-extrabold">Search</h2>
              <label className="mt-4 flex items-center gap-2 bg-white border border-[#E5E5E5] rounded-lg px-3 h-11 max-w-[560px]"><Search size={16} className="text-[#6B7280]" /><input autoFocus value={search} onChange={e => setSearch(e.target.value)} placeholder="Search deals, people, organisations…" className="w-full text-[14px] min-w-0" /></label>
              <div className="mt-4 space-y-2">
                {(search.trim() === "" ? [] : deals.filter(d => (d.title + d.org + d.person).toLowerCase().includes(search.toLowerCase()))).map(d => (
                  <button key={d.id} onClick={() => openDeal(d)} className="w-full text-left bg-white border border-[#E5E5E5] rounded-lg p-3 flex justify-between gap-3"><span><span className="text-[#1D6FF2] font-bold text-[14px]">{d.title}</span><span className="block text-[12px] text-[#6B7280]">{d.org} · {d.person}</span></span><span className="font-bold text-[14px]">{rand(d.value)}</span></button>
                ))}
                {search.trim() !== "" && deals.filter(d => (d.title + d.org + d.person).toLowerCase().includes(search.toLowerCase())).length === 0 && <p className="text-[13px] text-[#6B7280] bg-white border border-[#E5E5E5] rounded-lg p-4">No matches.</p>}
                {search.trim() === "" && <p className="text-[13px] text-[#6B7280]">Type to search deals, people and organisations.</p>}
              </div>
            </section>
          )}

          {view === "deals" && (
            <section>
              {/* PIPELINE TOP BAR */}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[26px] sm:text-[30px] font-extrabold leading-none">Deals</h2>
                    <label className="flex items-center gap-1 text-[14px] font-semibold text-[#262A33] cursor-pointer">
                      <select value={pipeline} onChange={e => setPipeline(e.target.value)} className="bg-transparent font-semibold cursor-pointer"><option>Sales Pipeline</option><option>Customer Success pipeline</option></select>
                      <ChevronDown size={15} className="text-[#6B7280]" />
                    </label>
                  </div>
                  <p className="text-[13px] text-[#6B7280] mt-1.5">{rand(total)} total, {rand(Math.round(weighted))} weighted, {openDeals.length} deals</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 bg-white border border-[#E5E5E5] rounded-lg px-3 h-9">
                    <Search size={15} className="text-[#6B7280] shrink-0" />
                    <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search deals" className="bg-transparent w-[130px] sm:w-[160px] text-[13px] min-w-0" />
                  </label>
                  <button onClick={() => showToast("Use search to filter deals")} className="bg-white border border-[#E5E5E5] rounded-lg px-3 h-9 text-[13px] font-semibold flex items-center gap-1.5"><Filter size={14} /> Filter</button>
                  <label className="flex items-center gap-1 bg-white border border-[#E5E5E5] rounded-lg px-3 h-9 text-[13px] font-semibold">
                    <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="bg-transparent font-semibold cursor-pointer"><option>All open</option><option>All won</option><option>All lost</option></select>
                    <ChevronDown size={14} className="text-[#6B7280]" />
                  </label>
                  <div className="flex bg-white border border-[#E5E5E5] rounded-lg overflow-hidden">
                    <button onClick={() => setPipelineView("pipeline")} className={`px-3 h-9 text-[13px] font-semibold flex items-center gap-1.5 ${pipelineView === "pipeline" ? "bg-[#EAF2FF] text-[#1D6FF2]" : ""}`}><LayoutGrid size={14} /> Pipeline View</button>
                    <button onClick={() => setPipelineView("list")} className={`px-3 h-9 text-[13px] font-semibold flex items-center gap-1.5 border-l border-[#E5E5E5] ${pipelineView === "list" ? "bg-[#EAF2FF] text-[#1D6FF2]" : ""}`}><ListIcon size={14} /> List View</button>
                  </div>
                  <button onClick={() => showToast("Import is a demo control in this mock-up")} className="bg-white border border-[#E5E5E5] rounded-lg px-3 h-9 text-[13px] font-semibold flex items-center gap-1.5"><Upload size={14} /> Import</button>
                </div>
              </div>

              {pipelineView === "pipeline" ? (
                <>
                  <div className="mt-5 flex gap-3 overflow-x-auto pb-3 snap-x">
                    {STAGES.map(stage => {
                      const col = openDeals.filter(d => d.stage === stage);
                      const sum = col.reduce((s, d) => s + d.value, 0);
                      return (
                        <div key={stage} onDragOver={e => { e.preventDefault(); setDragOver(stage); }} onDragLeave={() => setDragOver(null)} onDrop={e => { e.preventDefault(); if (dragId) moveDeal(dragId, stage); setDragId(null); setDragOver(null); }} className={`w-[264px] shrink-0 snap-start rounded-xl bg-[#F2F2F2] p-2 ${dragOver === stage ? "ring-2 ring-[#1D6FF2]" : ""}`}>
                          <div className="px-2 pt-1 pb-2 flex items-start justify-between gap-2">
                            <div><p className="font-extrabold text-[14px] leading-tight">{stage}</p><p className="text-[12px] text-[#6B7280] mt-0.5">{rand(sum)} • {col.length} deals • {PROB[stage]}%</p></div>
                            <button onClick={() => showToast(`${stage} menu is a demo control`)} aria-label={`${stage} menu`}><MoreHorizontal size={17} className="text-[#6B7280]" /></button>
                          </div>
                          <div className="space-y-2 min-h-[120px]">
                            {col.map(d => (
                              <article key={d.id} draggable onDragStart={() => setDragId(d.id)} onDragEnd={() => { setDragId(null); setDragOver(null); }} onClick={() => openDeal(d)} className="bg-white rounded-lg border border-[#E5E5E5] p-3 cursor-grab active:cursor-grabbing hover:border-[#1D6FF2]">
                                <h3 className="font-bold text-[14px] leading-snug text-[#1D6FF2] [overflow-wrap:anywhere]">{d.title}</h3>
                                <p className="text-[12px] text-[#6B7280] mt-1 [overflow-wrap:anywhere]">{d.org}</p>
                                <p className="text-[12px] text-[#262A33] mt-1.5 flex items-center gap-1.5"><Avatar name={d.person.split(" ")[0]} size={20} />{d.first}</p>
                                <p className="font-bold text-[14px] mt-2">{rand(d.value)}</p>
                                <p className="text-[12px] text-[#6B7280] mt-1 flex items-center gap-1">
                                  {d.days > 7 ? <><Flame size={12} className="text-[#E74C3C]" /><span className="text-[#E74C3C] font-semibold">Rotting — {d.days} days</span></> : <><Clock size={12} /> {d.days} days in stage</>}
                                </p>
                              </article>
                            ))}
                            {col.length === 0 && <p className="text-[12px] text-[#6B7280] text-center py-6 bg-white/60 rounded-lg border border-dashed border-[#E5E5E5]">No deals in this stage.</p>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {wonCount > 0 && <p className="text-[13px] bg-[#E6F7EE] border border-[#BFE8D0] text-[#1E7A4A] rounded-lg px-3 py-2 inline-block">Won: {wonCount} deal{wonCount > 1 ? "s" : ""} — see List View → All won.</p>}
                </>
              ) : (
                <>
                  <div className="mt-4 flex flex-wrap gap-2">{["All open", "All won", "All lost", "Rotting deals", "More than 3 months old"].map(f => <button key={f} onClick={() => { setListFilter(f); setSelectedRows([]); }} className={`px-3 h-8 rounded-full text-[13px] font-semibold border ${listFilter === f ? "bg-[#262A33] text-white border-[#262A33]" : "bg-white border-[#E5E5E5]"}`}>{f}</button>)}</div>
                  {selectedRows.length >= 2 && (
                    <div className="mt-4 bg-white border border-[#E5E5E5] rounded-lg px-4 py-3 flex flex-wrap items-center gap-3"><span className="font-bold text-[13px]">{selectedRows.length} selected</span><button onClick={() => showToast("Group email draft opened for selected deals")} className="bg-[#1D6FF2] text-white text-[13px] font-bold px-3 h-8 rounded-lg flex items-center gap-1.5"><Send size={14} /> Send group email</button><button onClick={() => showToast("Selected deals converted to leads in this demo")} className="bg-white border border-[#E5E5E5] text-[13px] font-bold px-3 h-8 rounded-lg">Convert to leads</button><button onClick={() => setShowBulkEdit(!showBulkEdit)} className="bg-white border border-[#E5E5E5] text-[13px] font-bold px-3 h-8 rounded-lg">Bulk edit</button><button onClick={() => setSelectedRows([])} className="text-[13px] text-[#1D6FF2] font-semibold">Clear</button></div>
                  )}
                  {showBulkEdit && selectedRows.length >= 2 && (
                    <div className="mt-3 bg-white border border-[#E5E5E5] rounded-lg p-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                      <label className="text-[12px] font-bold text-[#6B7280]">Stage<select value={bulkStage} onChange={e => setBulkStage(e.target.value as Stage | "")} className="block w-full border border-[#E5E5E5] rounded-lg px-3 h-9 mt-1 bg-white"><option value="">Keep current stage</option>{STAGES.map(s => <option key={s}>{s}</option>)}</select></label>
                      <label className="text-[12px] font-bold text-[#6B7280]">Owner<select value={bulkOwner} onChange={e => setBulkOwner(e.target.value)} className="block w-full border border-[#E5E5E5] rounded-lg px-3 h-9 mt-1 bg-white"><option value="">Keep current owner</option><option>Damien</option><option>Mia</option></select></label>
                      <label className="text-[12px] font-bold text-[#6B7280]">Value (ZAR)<input type="number" min="0" step="0.01" value={bulkValue} onChange={e => setBulkValue(e.target.value)} placeholder="Keep current values" className="block w-full border border-[#E5E5E5] rounded-lg px-3 h-9 mt-1 bg-white" /></label>
                      <button onClick={applyBulkEdit} className="bg-[#2CB46D] text-white font-bold text-[13px] px-4 h-9 rounded-lg">Apply to selected</button>
                      <label className="text-[12px] font-bold text-[#6B7280] sm:col-span-2 lg:col-span-4">Reason (required for owner changes or backward stage moves)<textarea value={bulkReason} onChange={e => setBulkReason(e.target.value)} rows={2} className="block w-full border border-[#E5E5E5] rounded-lg p-2 mt-1" /></label>
                    </div>
                  )}
                  <div className="mt-4 bg-white rounded-lg border border-[#E5E5E5] overflow-x-auto"><table className="w-full min-w-[980px] text-left text-[13px]"><thead><tr className="border-b border-[#E5E5E5] bg-[#F7F7F7] text-[#6B7280] text-[12px]"><th className="px-3 py-3 w-8"></th><th className="px-3 py-3">Title</th><th className="px-3 py-3">Label</th><th className="px-3 py-3">Value</th><th className="px-3 py-3">Organization</th><th className="px-3 py-3">Contact</th><th className="px-3 py-3">Pipeline</th><th className="px-3 py-3">Stage</th><th className="px-3 py-3">Expected close</th><th className="px-3 py-3">Owner</th></tr></thead>
                    <tbody>{listDeals.map(d => <tr key={d.id} onClick={() => openDeal(d)} className="border-b border-[#F2F2F2] last:border-0 hover:bg-[#F7FAFF] cursor-pointer"><td className="px-3 py-3" onClick={e => e.stopPropagation()}><input type="checkbox" checked={selectedRows.includes(d.id)} onChange={() => setSelectedRows(p => p.includes(d.id) ? p.filter(x => x !== d.id) : [...p, d.id])} className="w-4 h-4 accent-[#1D6FF2]" /></td><td className="px-3 py-3 font-bold text-[#1D6FF2] [overflow-wrap:anywhere]">{d.title}</td><td className="px-3 py-3"><LabelPill label={d.label} /></td><td className="px-3 py-3 mono font-bold">{rand(d.value)}</td><td className="px-3 py-3">{d.org}</td><td className="px-3 py-3">{d.person}</td><td className="px-3 py-3">{d.pipeline}</td><td className="px-3 py-3"><span className="font-bold" style={{ color: STAGE_COLOR[d.stage] }}>{d.status === "won" ? "Won" : d.status === "lost" ? "Lost" : d.stage}</span></td><td className="px-3 py-3">{d.close}</td><td className="px-3 py-3"><span className="flex items-center gap-2"><Avatar name={d.owner} size={22} />{d.owner}</span></td></tr>)}</tbody></table>
                    {listDeals.length === 0 && <p className="p-6 text-center text-[#6B7280] text-[13px]">No deals match this filter.</p>}</div>
                </>
              )}
            </section>
          )}

          {view === "leads" && (
            <section>
              <div className="flex flex-wrap justify-between gap-3 items-end"><div><h2 className="text-[26px] font-extrabold">Leads Inbox <span className="text-[16px] font-semibold text-[#6B7280]">{leads.length} leads</span></h2><p className="text-[13px] text-[#6B7280] mt-1">New enquiries. Open a lead to create a deal; leads remain prospects until that deal is Won.</p></div><button onClick={() => setShowAddLead(true)} className="bg-[#2CB46D] text-white font-bold text-[13px] px-3.5 h-9 rounded-lg flex items-center gap-1.5"><Plus size={16} /> Add Lead</button></div>
              <div className="mt-4 flex flex-wrap gap-2">{["All leads", "WARM LEAD", "HOT", "NEW"].map(f => <button key={f} onClick={() => setLeadFilter(f)} className={`px-3 h-8 rounded-full text-[13px] font-semibold border ${leadFilter === f ? "bg-[#262A33] text-white border-[#262A33]" : "bg-white border-[#E5E5E5]"}`}>{f}</button>)}</div>
              <div className="mt-4 bg-white rounded-lg border border-[#E5E5E5] overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-[13px]"><thead><tr className="border-b border-[#E5E5E5] bg-[#F7F7F7] text-[#6B7280] text-[12px]"><th className="px-4 py-3">Title</th><th className="px-3 py-3">Labels</th><th className="px-3 py-3">Source</th><th className="px-3 py-3">Lead created</th><th className="px-3 py-3">Contact person</th><th className="px-3 py-3">Industry</th><th className="px-3 py-3">Owner</th></tr></thead>
                  <tbody>{filteredLeads.map(l => <tr key={l.id} onClick={() => setSelectedLead(l)} className="border-b border-[#F2F2F2] last:border-0 hover:bg-[#F7FAFF] cursor-pointer"><td className="px-4 py-3 font-bold text-[#1D6FF2] [overflow-wrap:anywhere]">{l.title}{l.converted && <span className="ml-2 text-[11px] bg-[#E6F7EE] text-[#1E7A4A] px-1.5 py-0.5 rounded-full">Converted</span>}</td><td className="px-3 py-3"><LabelPill label={l.labels} /></td><td className="px-3 py-3 text-[#6B7280]">{l.source}</td><td className="px-3 py-3">{l.created}</td><td className="px-3 py-3"><span className="flex items-center gap-2"><Avatar name={l.first} size={24} />{l.person}</span><span className="block text-[#6B7280] text-[12px] mt-0.5">{l.org}</span></td><td className="px-3 py-3">{l.industry}</td><td className="px-3 py-3"><span className="flex items-center gap-2"><Avatar name={l.owner} size={24} />{l.owner}</span></td></tr>)}</tbody></table>
              </div>
            </section>
          )}

          {view === "activities" && (
            <section>
              <h2 className="text-[26px] font-extrabold">Activities</h2><p className="text-[13px] text-[#6B7280] mt-1">Week of 06–12 Aug 2026 · SAST. Tick an activity to mark it done.</p>
              <div className="mt-4 bg-white rounded-lg border border-[#E5E5E5] p-3 overflow-x-auto"><div className="grid grid-cols-7 min-w-[680px] gap-1 text-[12px]">{["Thu 06", "Fri 07", "Sat 08", "Sun 09", "Mon 10", "Tue 11", "Wed 12"].map(d => <div key={d} className="font-bold text-center py-2 bg-[#F7F7F7] rounded-md">{d}</div>)}{["Thu 06", "Fri 07", "Sat 08", "Sun 09", "Mon 10", "Tue 11", "Wed 12"].map(day => <div key={day} className="min-h-[90px] border border-[#F2F2F2] rounded-lg p-1.5 space-y-1">{activities.filter(a => a.day === day).map(a => <div key={a.id} className="rounded-md px-2 py-1.5 text-[11px] font-semibold leading-snug text-white" style={{ background: a.color, opacity: a.done ? 0.55 : 1 }}>{a.subject}</div>)}{activities.filter(a => a.day === day).length === 0 && <span className="text-[#D1D5DB] text-[11px] px-1">—</span>}</div>)}</div></div>
              <div className="mt-4 bg-white rounded-lg border border-[#E5E5E5] divide-y divide-[#F2F2F2]">
                {activities.map(a => <div key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3"><input type="checkbox" checked={a.done} onChange={() => setActivities(p => p.map(x => x.id === a.id ? { ...x, done: !x.done } : x))} className="w-4 h-4 accent-[#1D6FF2]" /><div className="flex-1 min-w-[200px]"><p className={`font-bold text-[13px] [overflow-wrap:anywhere] ${a.done ? "line-through text-[#9CA3AF]" : ""}`}>{a.subject}</p><p className="text-[12px] text-[#6B7280]">{a.deal} · {a.contact}</p></div><span className="text-[12px] font-bold bg-[#F7F7F7] px-2 py-1 rounded-full">{a.type}</span><span className="text-[12px] text-[#6B7280]">{a.due}</span></div>)}
              </div>
            </section>
          )}

          {view === "mail" && (
            <section>
              <h2 className="text-[26px] font-extrabold">Mail</h2>
              <div className="mt-4 flex gap-1">{["Inbox", "Sent", "Drafts"].map(t => <button key={t} onClick={() => setMailTab(t)} className={`px-3 h-8 rounded-full text-[13px] font-bold ${mailTab === t ? "bg-[#262A33] text-white" : "bg-white border border-[#E5E5E5]"}`}>{t}</button>)}</div>
              <div className="mt-4 bg-white border border-[#E5E5E5] rounded-lg divide-y divide-[#F2F2F2]">
                {[
                  { from: "Kylie Meyer", org: "Cape Fleet Logistics", subject: "Follow up to our meeting", time: "Thu 06 Aug · 10:12", preview: "Thanks for the walkthrough — can you send the materials we discussed?" },
                  { from: "Johan van Wyk", org: "Atlantic Transport", subject: "Fleet safety package — proposal", time: "Wed 05 Aug · 16:40", preview: "Please confirm pricing before Friday so we can sign off." },
                  { from: "Sarah Naidoo", org: "Harbor Cold Chain", subject: "Refrigerated fleet expansion", time: "Tue 04 Aug · 09:05", preview: "The expansion timeline works. Next step is the depot visit." },
                ].map((m, i) => (
                  <button key={i} onClick={() => showToast("Mail preview is a demo view")} className="w-full text-left px-4 py-3 flex gap-3 hover:bg-[#F7FAFF]"><Avatar name={m.from.split(" ")[0]} size={32} /><span className="min-w-0"><span className="font-bold text-[13px]">{m.subject}</span><span className="block text-[12px] text-[#6B7280]">{m.from} · {m.org} · {m.time}</span><span className="block text-[13px] text-[#262A33] mt-0.5 [overflow-wrap:anywhere]">{m.preview}</span></span></button>
                ))}
                {mailTab !== "Inbox" && <p className="px-4 py-6 text-[13px] text-[#6B7280] text-center">No messages in {mailTab}.</p>}
              </div>
            </section>
          )}

          {view === "insights" && (
            <section>
              <h2 className="text-[26px] font-extrabold">Insights</h2><p className="text-[13px] text-[#6B7280] mt-1">August 2026 · SAST · ZAR</p>
              <div className="grid lg:grid-cols-[260px_1fr] gap-4 mt-4 items-start">
                <div className="bg-white border border-[#E5E5E5] rounded-lg divide-y divide-[#F2F2F2]">{["Deals won over time", "Deal progress", "Deal duration", "Deal conversion", "Activities completed"].map((r, i) => <button key={r} onClick={() => showToast(`${r} report is a demo view`)} className={`w-full flex justify-between px-4 py-3.5 text-left hover:bg-[#F7FAFF] ${i === 0 ? "text-[#1D6FF2]" : ""}`}><span className="font-bold text-[14px]">{r}</span><span className="text-[#9CA3AF] flex items-center gap-1 text-[13px]">Open <ArrowRight size={14} /></span></button>)}</div>
                <div className="space-y-4">
                  <div className="grid sm:grid-cols-3 gap-3">{[["Deals won", "7"], ["Average deal value", "R 19,333"], ["Revenue forecast", rand(Math.round(weighted))]].map(([l, v]) => <div key={l} className="bg-white border border-[#E5E5E5] rounded-lg p-4"><p className="text-[12px] font-bold text-[#6B7280]">{l}</p><p className="text-[24px] font-extrabold mt-1">{v}</p><p className="text-[12px] text-[#1E7A4A] font-bold flex items-center gap-1 mt-1"><TrendingUp size={13} /> On track</p></div>)}</div>
                  <div className="grid md:grid-cols-2 gap-4">
                    <div className="bg-white border border-[#E5E5E5] rounded-lg p-4"><h3 className="font-extrabold">Activities completed</h3><div className="h-[220px] mt-3"><ResponsiveContainer width="100%" height="100%"><BarChart data={[{ d: "Mon", v: 4 }, { d: "Tue", v: 6 }, { d: "Wed", v: 3 }, { d: "Thu", v: 7 }, { d: "Fri", v: 5 }]}><CartesianGrid strokeDasharray="3 3" stroke="#E5E5E5" /><XAxis dataKey="d" /><YAxis /><Tooltip /><Bar dataKey="v" fill="#1D6FF2" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div></div>
                    <div className="bg-white border border-[#E5E5E5] rounded-lg p-4"><h3 className="font-extrabold">Deals won over time</h3><div className="h-[220px] mt-3"><ResponsiveContainer width="100%" height="100%"><LineChart data={[{ d: "W1", v: 1 }, { d: "W2", v: 3 }, { d: "W3", v: 5 }, { d: "W4", v: 7 }]}><CartesianGrid strokeDasharray="3 3" stroke="#E5E5E5" /><XAxis dataKey="d" /><YAxis /><Tooltip /><Line type="monotone" dataKey="v" stroke="#2CB46D" strokeWidth={3} /></LineChart></ResponsiveContainer></div></div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {view === "automations" && (
            <section className="grid lg:grid-cols-[280px_1fr] gap-4 items-start">
              <div><h2 className="text-[26px] font-extrabold">Automations</h2><p className="text-[13px] text-[#6B7280] mt-1">Templates that keep deals moving.</p>
                <div className="mt-4 space-y-2">{[{ id: 1, t: "Activity follow-up" }, { id: 2, t: "Engage with deals progressing" }, { id: 3, t: "Re-engage inactive deals" }].map(a => <button key={a.id} onClick={() => setActiveAutomation(a.id)} className={`w-full text-left bg-white border rounded-lg px-4 py-3 font-bold text-[14px] flex justify-between ${activeAutomation === a.id ? "border-[#1D6FF2] ring-1 ring-[#1D6FF2]" : "border-[#E5E5E5]"}`}>{a.t}<span className={`text-[11px] px-2 py-0.5 rounded-full ${autoOn[a.id] ? "bg-[#E6F7EE] text-[#1E7A4A]" : "bg-[#F7F7F7] text-[#6B7280]"}`}>{autoOn[a.id] ? "On" : "Off"}</span></button>)}</div></div>
              <div className="bg-white border border-[#E5E5E5] rounded-lg p-4 sm:p-5">
                <div className="flex flex-wrap justify-between gap-3"><div><h3 className="font-extrabold text-[18px]">{activeAutomation === 1 ? "Activity follow-up" : activeAutomation === 2 ? "Engage with deals progressing" : "Re-engage inactive deals"}</h3><p className="text-[13px] text-[#6B7280] mt-1">Runs automatically when the trigger fires.</p></div>
                  <button onClick={() => { setAutoOn(p => ({ ...p, [activeAutomation]: !p[activeAutomation] })); showToast("Automation updated"); }} className={`px-4 h-9 rounded-lg font-bold text-[13px] ${autoOn[activeAutomation] ? "bg-[#262A33] text-white" : "bg-[#2CB46D] text-white"}`}>{autoOn[activeAutomation] ? "Turn off" : "Turn on"}</button></div>
                <div className="mt-5 space-y-3">
                  <div className="border border-dashed border-[#D1D5DB] rounded-lg p-4"><p className="text-[11px] font-bold tracking-widest text-[#9CA3AF]">WHEN</p><p className="font-bold mt-1">Deal moved to Proposal Made</p></div>
                  <div className="text-center text-[#9CA3AF]">↓</div>
                  <div className="border border-dashed border-[#D1D5DB] rounded-lg p-4"><p className="text-[11px] font-bold tracking-widest text-[#9CA3AF]">THEN</p><p className="font-bold mt-1">Send email using template “Materials after contact”</p><p className="text-[13px] text-[#6B7280] mt-1">Track open: Yes · Send to deal contact · Delay: none</p></div>
                  <div className="bg-[#FEF9E7] rounded-lg p-4 text-[13px]"><span className="font-bold">Preview:</span> “Hi {selectedDeal?.first || "Kylie"}, following our conversation — here are the materials we discussed…”</div>
                </div>
              </div>
            </section>
          )}

          {view === "settings" && (
            <section>
              <h2 className="text-[26px] font-extrabold">Settings</h2>
              <div className="mt-4 bg-white border border-[#E5E5E5] rounded-lg p-5 max-w-[640px]">
                <p className="font-bold">Pipeline stages</p>
                <div className="mt-3 space-y-2">{STAGES.map((s, i) => <div key={s} className="flex justify-between items-center border border-[#E5E5E5] rounded-lg px-3 py-2.5 text-[13px]"><span className="font-bold flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ background: STAGE_COLOR[s] }} />{i + 1}. {s}</span><span className="text-[#6B7280]">{PROB[s]}% probability</span></div>)}</div>
                <p className="text-[13px] text-[#6B7280] mt-4">Currency: ZAR · Time zone: SAST · Fictional Orion customers only.</p>
                <div className="mt-4 rounded-lg border border-[#FDE68A] bg-[#FEF9E7] p-4 text-[13px]"><b>Invoice and stock rule</b><p className="mt-1">The Invoice pipeline stage is a quote awaiting a decision, not a formal invoice; it is not Won and does not deduct stock. The business stock-deduction trigger is issuing the formal customer invoice. This prototype and current SalesDesk flow record requirements only; invoice stock posting is not implemented.</p></div>
              </div>
            </section>
          )}
        </main>
      </div>

      {/* DRAG BOTTOM BAR */}
      {dragId !== null && (
        <div className="fixed bottom-0 left-0 right-0 z-40 bg-[#262A33] px-3 py-3">
          <div className="max-w-[900px] mx-auto flex gap-2">
            {(["DELETE", "LOST", "WON", "MOVE TO"] as const).map(action => (
              <button key={action} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (action === "DELETE") deleteDeal(dragId); if (action === "LOST") endDeal(dragId, "lost"); if (action === "WON") endDeal(dragId, "won"); if (action === "MOVE TO") { const d = deals.find(x => x.id === dragId); if (d) { const next = STAGES[(STAGES.indexOf(d.stage) + 1) % STAGES.length]; moveDeal(dragId, next); } } setDragId(null); }}
                className={`flex-1 h-11 rounded-lg font-extrabold text-[13px] sm:text-[14px] ${action === "WON" ? "bg-[#2CB46D] text-white" : action === "LOST" ? "bg-[#E74C3C] text-white" : action === "DELETE" ? "bg-white/10 text-white border border-white/20" : "bg-white text-[#262A33]"}`}>{action === "MOVE TO" ? "MOVE TO →" : action}</button>
            ))}
          </div>
          <p className="text-center text-white/70 text-[12px] mt-1.5">Drop the deal on an action — or on a column to change its stage.</p>
        </div>
      )}

      {/* DEAL DETAIL — full-width drawer */}
      {selectedDeal && (
        <div className="fixed inset-0 z-50 overflow-y-auto pt-[max(1rem,var(--safe-area-inset-top))] pb-6 bg-black/40" onClick={() => setSelectedDealId(null)}>
          <div className="min-h-full flex items-start justify-center p-2 sm:p-4" onClick={e => e.stopPropagation()}>
            <div className="bg-[#F7F7F7] w-full max-w-[1160px] rounded-xl shadow-2xl overflow-hidden">
              <div className="bg-white border-b border-[#E5E5E5] px-4 sm:px-6 py-4">
                <button onClick={() => setSelectedDealId(null)} className="flex items-center gap-1.5 text-[13px] font-bold text-[#6B7280] hover:text-[#262A33]"><ArrowLeft size={15} /> Back to Pipeline</button>
                <div className="flex flex-wrap justify-between gap-3 mt-3">
                  <h2 className="text-[22px] sm:text-[26px] font-extrabold [overflow-wrap:anywhere]">{selectedDeal.title}</h2>
                  <div className="flex items-center gap-3">
                    <span className="flex items-center gap-2 text-[13px] font-semibold"><Avatar name={selectedDeal.owner} size={28} />{selectedDeal.owner}</span>
                    <span className="text-[13px] text-[#6B7280] flex items-center gap-1"><Users size={14} /> 2 followers</span>
                    <button onClick={() => endDeal(selectedDeal.id, "lost")} className="border border-[#F5C6C0] text-[#C0392B] font-bold text-[13px] px-4 h-9 rounded-lg bg-white">Lost</button>
                    <button onClick={() => endDeal(selectedDeal.id, "won")} className="bg-[#2CB46D] text-white font-bold text-[13px] px-4 h-9 rounded-lg">Won</button>
                    <button onClick={() => setSelectedDealId(null)} className="p-2" aria-label="Close deal detail"><X size={18} /></button>
                  </div>
                </div>
                {/* Progress */}
                <div className="flex gap-1 mt-4">{STAGES.map((s, i) => { const active = STAGES.indexOf(selectedDeal.stage) >= i; return <div key={s} className="flex-1"><div className="h-2.5 rounded-full" style={{ background: active ? "#1D6FF2" : "#E5E5E5" }} /><p className="text-[11px] font-bold mt-1.5 text-center [overflow-wrap:anywhere]">{s}</p><p className="text-[11px] text-[#6B7280] text-center">{selectedDeal.stageDays[i]} days</p></div>; })}</div>
                <p className="text-[12px] text-[#6B7280] mt-2">Days in stage: {selectedDeal.days} days · Stage: {selectedDeal.stage} · {selectedDeal.status !== "open" && <span className="font-bold text-[#1E7A4A]">This deal is {selectedDeal.status}.</span>}</p>
                {selectedDeal.stage === "Invoice" && selectedDeal.status === "open" && <div role="status" className="mt-3 rounded-lg border border-[#FDE68A] bg-[#FEF9E7] px-3 py-2 text-[13px]"><b>Invoice — Awaiting decision, NOT Won.</b> This pipeline stage is still open; it does not create a customer or deduct stock.</div>}
              </div>

              <div className="grid lg:grid-cols-[60%_40%] gap-4 p-4 sm:p-5 items-start">
                {/* LEFT 60% */}
                <div className="space-y-4 min-w-0">
                  <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
                    <p className="text-[11px] font-bold tracking-widest text-[#9CA3AF]">SUMMARY</p>
                    <p className="mono text-[24px] font-bold mt-2">{rand(selectedDeal.value)}</p>
                    <div className="grid sm:grid-cols-4 gap-3 mt-3 text-[13px]"><p><span className="text-[#6B7280]">Label</span><br /><span className="inline-block mt-1"><LabelPill label={selectedDeal.label} /></span></p><p><span className="text-[#6B7280]">Expected close date</span><br /><b>{selectedDeal.close}</b></p><p><span className="text-[#6B7280]">Probability</span><br /><b>{PROB[selectedDeal.stage]}%</b></p><p><span className="text-[#6B7280]">Vehicle count</span><br /><b>{selectedDeal.vehicleCount ?? "Not set"}</b></p></div>
                    <div className="mt-4 border-t pt-3"><p className="text-[12px] font-bold text-[#6B7280]">Stock requirements · no stock deduction at deal creation</p>{selectedDeal.stockRequirements?.length ? selectedDeal.stockRequirements.map((item) => <p key={item.sku} className="mt-1 text-[13px]">{item.sku}: {item.quantity} required</p>) : <p className="mt-1 text-[13px] text-[#6B7280]">No stock requirements recorded.</p>}</div>
                  </div>
                  <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
                    <p className="text-[11px] font-bold tracking-widest text-[#9CA3AF] flex items-center gap-1"><Building2 size={12} /> ORGANIZATION</p>
                    <p className="font-bold mt-2 [overflow-wrap:anywhere]">{selectedDeal.org}</p>
                    <p className="mt-2"><LabelPill label={selectedDeal.companyType === "prospect" ? "CUSTOMER LEAD" : "CUSTOMER"} /></p>
                    <p className="text-[13px] text-[#262A33] mt-2 flex gap-1.5"><MapPin size={14} className="shrink-0 mt-0.5 text-[#6B7280]" /><span className="[overflow-wrap:anywhere]">{selectedDeal.address}</span></p>
                    <p className="text-[13px] mt-2">Industry: <b>{selectedDeal.industry}</b> · Employees: <b>{selectedDeal.employees}</b></p>
                  </div>
                  <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
                    <p className="text-[11px] font-bold tracking-widest text-[#9CA3AF] flex items-center gap-1"><Users size={12} /> PERSON</p>
                    <p className="font-bold mt-2">{selectedDeal.person}</p>
                    <p className="text-[13px] text-[#262A33] mt-1.5 flex gap-1.5 items-center"><Phone size={13} className="text-[#6B7280]" /> {selectedDeal.phone}</p>
                    <p className="text-[13px] text-[#262A33] mt-1 flex gap-1.5 items-center [overflow-wrap:anywhere]"><Mail size={13} className="text-[#6B7280]" /> {selectedDeal.email}</p>
                    <div className="grid grid-cols-2 gap-3 mt-3 text-[13px]"><p><span className="text-[#6B7280]">First name</span><br /><b>{selectedDeal.first}</b></p><p><span className="text-[#6B7280]">Last name</span><br /><b>{selectedDeal.last}</b></p></div>
                  </div>
                  <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
                    <p className="text-[11px] font-bold tracking-widest text-[#9CA3AF]">PARTICIPANTS</p>
                    <div className="flex gap-2 mt-2 items-center"><Avatar name={selectedDeal.owner} /><Avatar name="Mia" /><span className="text-[13px]">+ 1 follower</span></div>
                  </div>
                </div>

                {/* RIGHT 40% */}
                <div className="space-y-4 min-w-0">
                  <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
                    <div className="flex flex-wrap gap-1">{["Notes", "Activity", "Call", "Email", "Files", "Documents", "Invoice"].map(t => <button key={t} onClick={() => setDetailTab(t)} className={`px-3 h-8 rounded-full text-[13px] font-bold ${detailTab === t ? "bg-[#262A33] text-white" : "bg-[#F7F7F7] text-[#262A33]"}`}>{t}</button>)}</div>
                    {detailTab === "Notes" && <div className="mt-3"><textarea value={noteText} onChange={e => setNoteText(e.target.value)} placeholder="Write a note…" className="w-full border border-[#E5E5E5] rounded-lg p-3 text-[13px] min-h-[70px]" /><button onClick={() => { if (!noteText.trim()) return; setDeals(p => p.map(d => d.id === selectedDeal.id ? { ...d, notes: [...d.notes, noteText] } : d)); setNoteText(""); showToast("Note added"); }} className="mt-2 bg-[#2CB46D] text-white font-bold text-[13px] px-4 h-9 rounded-lg">Save note</button>{selectedDeal.notes.map((n, i) => <p key={i} className="mt-2 text-[13px] bg-[#F7F7F7] rounded-lg px-3 py-2 [overflow-wrap:anywhere]">{n}</p>)}</div>}
                    {detailTab !== "Notes" && <p className="mt-3 text-[13px] text-[#6B7280]">Open the {detailTab} tab to add a {detailTab.toLowerCase()} entry for this deal.</p>}
                  </div>

                  <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
                    <p className="text-[11px] font-bold tracking-widest text-[#9CA3AF]">FOCUS · NEXT STEP</p>
                    <div className="mt-2 bg-[#FEF9E7] border border-[#FDE68A] rounded-lg p-3"><p className="font-bold text-[14px]">Follow up to our meeting <span className="text-[11px] bg-white border border-[#E5E5E5] px-1.5 py-0.5 rounded ml-1">DRAFT</span></p><p className="text-[13px] text-[#6B7280] mt-1">Meeting with {selectedDeal.first} — Aug 8 · Send the materials and confirm the next step.</p></div>
                  </div>

                  <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
                    <div className="flex flex-wrap justify-between gap-2"><h3 className="font-extrabold">History</h3><div className="flex flex-wrap gap-1">{["All", "Notes", "Activities", "Email", "Files"].map(f => <button key={f} onClick={() => setDetailHistoryFilter(f)} className={`px-2.5 h-7 rounded-full text-[12px] font-bold ${detailHistoryFilter === f ? "bg-[#262A33] text-white" : "bg-[#F7F7F7]"}`}>{f}</button>)}</div></div>
                    <div className="mt-3 space-y-2 text-[13px]">
                      {(detailHistoryFilter === "All" || detailHistoryFilter === "Activities") && <p className="bg-[#F7F7F7] rounded-lg px-3 py-2.5"><b>Demo updated</b> — depot walkthrough booked · <span className="text-[#6B7280]">by Lance · 02 Aug 2026, 09:45 SAST</span></p>}
                      {(detailHistoryFilter === "All" || detailHistoryFilter === "Files") && <p className="bg-[#F7F7F7] rounded-lg px-3 py-2.5 flex gap-2"><FileText size={15} className="mt-0.5 shrink-0" /><span><b>Invoice</b> — draft attached · <span className="text-[#6B7280]">by Lance</span></span></p>}
                      {(detailHistoryFilter === "All" || detailHistoryFilter === "Notes") && <p className="bg-[#F7F7F7] rounded-lg px-3 py-2.5"><b>Comment</b> — “Confirm pricing before Friday.” · <span className="text-[#6B7280]">by Lance</span></p>}
                      {(detailHistoryFilter === "All" || detailHistoryFilter === "Email") && <p className="bg-[#F7F7F7] rounded-lg px-3 py-2.5"><b>Email</b> — Follow up to our meeting (draft) · <span className="text-[#6B7280]">by Lance</span></p>}
                    </div>
                  </div>
                </div>
              </div>

              {/* ORION AUDIT STRIP — only non-Pipedrive part */}
              <div className="px-4 sm:px-5 pb-5">
                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="bg-white border border-[#E5E5E5] rounded-lg p-4"><h3 className="font-extrabold flex items-center gap-1.5"><Clock size={15} /> Stage History</h3><div className="mt-3 space-y-2.5">{selectedDeal.history.map((h, i) => <div key={i} className="text-[13px] border-l-2 border-[#1D6FF2] pl-3"><p className="font-bold">{h.from} → {h.to}</p><p className="text-[#6B7280] text-[12px]">Changed by {h.by} (user) · {h.at}</p>{h.note && <p className="text-[#6B7280] mt-1">{h.note}</p>}</div>)}</div></div>
                  <div className="bg-white border border-[#E5E5E5] rounded-lg p-4"><h3 className="font-extrabold flex items-center gap-1.5"><Users size={15} /> Assignment History</h3><div className="mt-3 space-y-2.5">{selectedDeal.assign.map((a, i) => <div key={i} className="text-[13px] border-l-2 border-[#2CB46D] pl-3"><p className="font-bold">From: {a.from} → To: {a.to}</p><p className="text-[#6B7280] text-[12px]">Changed by {a.by} (user) · Reason: {a.reason} · {a.at}</p></div>)}</div></div>
                </div>
                {selectedDeal.leadActivityHistory?.length ? <div className="mt-4 bg-white border border-[#E5E5E5] rounded-lg p-4"><h3 className="font-extrabold">Lead Activity History · Linked to this deal</h3><div className="mt-3 space-y-2">{selectedDeal.leadActivityHistory.map((entry, index) => <p key={`${entry.subject}-${index}`} className="border-l-2 border-[#7c3aed] pl-3 text-[13px]"><b>{entry.subject}</b><span className="block text-[12px] text-[#6B7280]">{entry.by} · {entry.at}</span></p>)}</div></div> : null}
                <p className="text-[13px] mt-3 text-[#262A33]">Owner: <b>{selectedDeal.owner} (agent)</b> &nbsp;|&nbsp; Created by: <b>{selectedDeal.createdBy} (user)</b></p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* LEAD DRAWER */}
      {selectedLead && (
        <div className="fixed inset-0 z-50 overflow-y-auto pt-[max(1rem,var(--safe-area-inset-top))] pb-6 bg-black/40" onClick={() => setSelectedLead(null)}>
          <div className="min-h-full flex items-center justify-center p-3 sm:p-6" onClick={e => e.stopPropagation()}>
            <div className="bg-white w-full max-w-[560px] rounded-xl p-5 shadow-2xl">
              <div className="flex justify-between gap-3"><div><p className="text-[11px] font-bold tracking-widest text-[#9CA3AF]">LEAD · DETAILS</p><h3 className="text-[20px] font-extrabold mt-1 [overflow-wrap:anywhere]">{selectedLead.title}</h3></div><button onClick={() => setSelectedLead(null)} className="p-2" aria-label="Close lead"><X size={18} /></button></div>
              <div className="grid sm:grid-cols-2 gap-3 mt-4 text-[13px]"><p><b>Status</b><br />{selectedLead.converted ? "Converted — customer created on Won" : "Customer Lead · Prospect"}</p><p><b>Source</b><br />{selectedLead.source}</p><p><b>Contact person</b><br />{selectedLead.person}<br /><span className="text-[#6B7280]">Cellphone: {selectedLead.cellphone || selectedLead.phone || "—"}<br />Landline: {selectedLead.landline || "—"}<br />{selectedLead.email}</span></p><p><b>Customer Lead company</b><br />{selectedLead.org}<br /><span className="text-[#6B7280]">{selectedLead.industry}</span></p><p><b>Vehicle estimate</b><br />{selectedLead.vehicleCountEstimate ?? "Not set"}</p></div>
              {selectedLead.notes && <p className="mt-3 rounded-lg bg-[#F7F7F7] p-3 text-[13px]"><b>Notes:</b> {selectedLead.notes}</p>}
              <div className="mt-4 border-t pt-3"><h4 className="font-bold text-[13px]">Lead Activity History</h4>{(selectedLead.activityHistory ?? [{ subject: "Lead created", at: selectedLead.created, by: selectedLead.owner }]).map((entry, index) => <p key={`${entry.subject}-${index}`} className="mt-2 border-l-2 border-[#7c3aed] pl-3 text-[13px]"><b>{entry.subject}</b><span className="block text-[12px] text-[#6B7280]">{entry.by} · {entry.at}</span></p>)}</div>
              <button disabled={selectedLead.converted} onClick={() => convertLead(selectedLead)} className="mt-5 w-full bg-[#2CB46D] disabled:bg-[#D1D5DB] text-white font-bold h-11 rounded-lg">{selectedLead.converted ? "Customer created after Won" : "Convert to deal →"}</button>
              <p className="text-[12px] text-[#6B7280] mt-2 text-center">Creates a Qualified deal with linked Lead history; the Lead remains a prospect until the deal is Won.</p>
            </div>
          </div>
        </div>
      )}

      {/* ADD LEAD */}
      {showAddLead && (
        <div className="fixed inset-0 z-50 overflow-y-auto pt-[max(1rem,var(--safe-area-inset-top))] pb-6 bg-black/40" onClick={() => setShowAddLead(false)}>
          <div className="min-h-full flex items-center justify-center p-3 sm:p-6" onClick={e => e.stopPropagation()}>
            <div className="bg-white w-full max-w-[620px] rounded-xl p-5 shadow-2xl">
              <div className="flex justify-between"><div><h3 className="text-[20px] font-extrabold">Add Lead</h3><p className="mt-1 text-[12px] text-[#6B7280]">A Customer Lead is a prospect, not a customer.</p></div><button onClick={() => setShowAddLead(false)} className="p-2" aria-label="Close add lead"><X size={18} /></button></div>
              <div className="grid sm:grid-cols-2 gap-3 mt-4 text-[13px]">
                <label className="block"><span className="font-bold">Company / Customer Lead company *</span><input value={newLead.company} onChange={e => setNewLead({ ...newLead, company: e.target.value })} className="w-full border border-[#E5E5E5] rounded-lg px-3 h-10 mt-1" /></label>
                <label className="block"><span className="font-bold">Contact person *</span><input value={newLead.person} onChange={e => setNewLead({ ...newLead, person: e.target.value })} className="w-full border border-[#E5E5E5] rounded-lg px-3 h-10 mt-1" /></label>
                <label className="block"><span className="font-bold">Cellphone</span><input value={newLead.cellphone} onChange={e => setNewLead({ ...newLead, cellphone: e.target.value })} className="w-full border border-[#E5E5E5] rounded-lg px-3 h-10 mt-1" /></label>
                <label className="block"><span className="font-bold">Landline</span><input value={newLead.landline} onChange={e => setNewLead({ ...newLead, landline: e.target.value })} className="w-full border border-[#E5E5E5] rounded-lg px-3 h-10 mt-1" /></label>
                <label className="block"><span className="font-bold">Email</span><input type="email" value={newLead.email} onChange={e => setNewLead({ ...newLead, email: e.target.value })} className="w-full border border-[#E5E5E5] rounded-lg px-3 h-10 mt-1" /></label>
                <label className="block"><span className="font-bold">Source</span><input value={newLead.source} onChange={e => setNewLead({ ...newLead, source: e.target.value })} placeholder="Website, referral, WhatsApp…" className="w-full border border-[#E5E5E5] rounded-lg px-3 h-10 mt-1" /></label>
                <label className="block"><span className="font-bold">Vehicle count estimate</span><input type="number" min="0" step="1" value={newLead.vehicleCountEstimate} onChange={e => setNewLead({ ...newLead, vehicleCountEstimate: e.target.value })} className="w-full border border-[#E5E5E5] rounded-lg px-3 h-10 mt-1" /></label>
                <label className="block sm:col-span-2"><span className="font-bold">Notes</span><textarea rows={3} value={newLead.notes} onChange={e => setNewLead({ ...newLead, notes: e.target.value })} className="w-full border border-[#E5E5E5] rounded-lg p-3 mt-1" /></label>
              </div>
              <button onClick={addLead} className="mt-5 w-full bg-[#2CB46D] text-white font-bold h-11 rounded-lg">Create lead</button>
            </div>
          </div>
        </div>
      )}

      {/* ADD DEAL */}
      {showAdd && (
        <div className="fixed inset-0 z-50 overflow-y-auto pt-[max(1rem,var(--safe-area-inset-top))] pb-6 bg-black/40" onClick={() => { setShowAdd(false); setLeadToDealId(null); }}>
          <div className="min-h-full flex items-center justify-center p-3 sm:p-6" onClick={e => e.stopPropagation()}>
            <div className="bg-white w-full max-w-[760px] rounded-xl p-5 shadow-2xl">
              <div className="flex justify-between"><div><h3 className="text-[20px] font-extrabold">{leadToDealId ? "Convert Lead to Deal" : "Add Deal"}</h3><p className="mt-1 text-[12px] text-[#6B7280]">A deal must link to an existing Customer or a Customer Lead company.</p></div><button onClick={() => { setShowAdd(false); setLeadToDealId(null); }} className="p-2" aria-label="Close add deal"><X size={18} /></button></div>
              <div className="grid sm:grid-cols-2 gap-3 mt-4 text-[13px]">
                <label className="block"><span className="font-bold">Contact person</span><input value={newDeal.person} onChange={e => setNewDeal({ ...newDeal, person: e.target.value })} placeholder="e.g. Kylie Meyer" className="w-full border border-[#E5E5E5] rounded-lg px-3 h-10 mt-1" /></label>
                <label className="block"><span className="font-bold">Company type</span><select value={newDeal.companyType} onChange={e => setNewDeal({ ...newDeal, companyType: e.target.value as "customer" | "prospect", org: "" })} className="w-full border border-[#E5E5E5] rounded-lg px-3 h-10 mt-1 bg-white"><option value="customer">Existing Customer</option><option value="prospect">Customer Lead</option></select></label>
                <label className="block"><span className="font-bold">{newDeal.companyType === "customer" ? "Existing Customer" : "Customer Lead company"} *</span><select required value={newDeal.org} onChange={e => setNewDeal({ ...newDeal, org: e.target.value })} className="w-full border border-[#E5E5E5] rounded-lg px-3 h-10 mt-1 bg-white"><option value="">Select a company</option>{(newDeal.companyType === "customer" ? existingOrganizations : customerLeadCompanies).map(company => <option key={company}>{company}</option>)}</select></label>
                <label className="block sm:col-span-2"><span className="font-bold">Title</span><input value={newDeal.title} onChange={e => setNewDeal({ ...newDeal, title: e.target.value })} placeholder="e.g. Cape Fleet - 50 trackers" className="w-full border border-[#E5E5E5] rounded-lg px-3 h-10 mt-1" /></label>
                <label className="block"><span className="font-bold">Value (ZAR)</span><input inputMode="numeric" value={newDeal.value} onChange={e => setNewDeal({ ...newDeal, value: e.target.value })} className="w-full border border-[#E5E5E5] rounded-lg px-3 h-10 mt-1" /></label>
                <label className="block"><span className="font-bold">Label</span><select value={newDeal.label} onChange={e => setNewDeal({ ...newDeal, label: e.target.value })} className="w-full border border-[#E5E5E5] rounded-lg px-3 h-10 mt-1 bg-white"><option>WARM LEAD</option><option>HOT</option><option>NEW</option></select></label>
                <label className="block"><span className="font-bold">Pipeline</span><select value={newDeal.pipeline} onChange={e => setNewDeal({ ...newDeal, pipeline: e.target.value })} className="w-full border border-[#E5E5E5] rounded-lg px-3 h-10 mt-1 bg-white"><option>Sales Pipeline</option><option>Customer Success pipeline</option></select></label>
                <label className="block"><span className="font-bold">Expected close date</span><input type="date" value={newDeal.close} onChange={e => setNewDeal({ ...newDeal, close: e.target.value })} className="w-full border border-[#E5E5E5] rounded-lg px-3 h-10 mt-1" /></label>
                <label className="block"><span className="font-bold">Vehicle count *</span><input type="number" min="0" step="1" value={newDeal.vehicleCount} onChange={e => setNewDeal({ ...newDeal, vehicleCount: e.target.value })} className="w-full border border-[#E5E5E5] rounded-lg px-3 h-10 mt-1" /></label>
              </div>
              <div className="mt-4 rounded-lg border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-bold text-[13px]">Stock items + quantities *</p><p className="text-[12px] text-[#6B7280]">Requirements only. Stock on hand is not deducted when creating a deal.</p></div><button type="button" onClick={() => setNewDeal({ ...newDeal, stockRequirements: [...newDeal.stockRequirements, { sku: "", quantity: "" }] })} className="rounded-lg border px-3 h-8 text-[12px] font-bold">+ Add item</button></div>
                <div className="mt-3 space-y-2">{newDeal.stockRequirements.map((row, index) => <div key={index} className="grid grid-cols-[1fr_120px_auto] gap-2 items-center"><select required value={row.sku} onChange={e => setNewDeal({ ...newDeal, stockRequirements: newDeal.stockRequirements.map((item, rowIndex) => rowIndex === index ? { ...item, sku: e.target.value } : item) })} className="w-full border border-[#E5E5E5] rounded-lg px-3 h-9 bg-white"><option value="">Select stock item</option>{STOCK_ITEMS.map(sku => <option key={sku}>{sku}</option>)}</select><input required type="number" min="1" step="1" placeholder="Quantity" value={row.quantity} onChange={e => setNewDeal({ ...newDeal, stockRequirements: newDeal.stockRequirements.map((item, rowIndex) => rowIndex === index ? { ...item, quantity: e.target.value } : item) })} className="border border-[#E5E5E5] rounded-lg px-3 h-9" /><button type="button" disabled={newDeal.stockRequirements.length === 1} onClick={() => setNewDeal({ ...newDeal, stockRequirements: newDeal.stockRequirements.filter((_, rowIndex) => rowIndex !== index) })} className="px-2 text-[#C0392B]" aria-label="Remove stock item">Remove</button></div>)}</div>
              </div>
              <div className="mt-4"><div className="flex justify-between text-[13px] font-bold"><span>Pipeline stage: {newDeal.stage}</span><span>Probability {newDeal.prob}%</span></div>
                <div className="flex gap-1 mt-2">{STAGES.map(s => <button key={s} onClick={() => setNewDeal({ ...newDeal, stage: s, prob: String(PROB[s]) })} className={`flex-1 h-2.5 rounded-full ${STAGES.indexOf(newDeal.stage) >= STAGES.indexOf(s) ? "bg-[#1D6FF2]" : "bg-[#E5E5E5]"}`} aria-label={`Stage ${s}`} />)}</div>
                <div className="flex gap-1 mt-1">{STAGES.map(s => <span key={s} className="flex-1 text-center text-[11px] font-bold">{s}</span>)}</div>
                <p className="mt-2 text-[12px] text-[#6B7280]">Invoice is an open stage — not Won. Only the Won action creates or links a Customer.</p>
              </div>
              <button onClick={addDeal} className="mt-5 w-full bg-[#2CB46D] text-white font-bold h-11 rounded-lg">Create deal</button>
            </div>
          </div>
        </div>
      )}

      {toast && <div role="status" className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] bg-[#262A33] text-white text-[13px] font-semibold px-4 py-3 rounded-lg shadow-2xl flex items-center gap-2 max-w-[92vw] [overflow-wrap:anywhere]"><CircleCheck size={16} className="text-[#2CB46D] shrink-0" />{toast}</div>}
      <div className="h-6" />
    </div>
  );
}
