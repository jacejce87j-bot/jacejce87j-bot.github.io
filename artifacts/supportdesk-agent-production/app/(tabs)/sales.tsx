import { Feather } from '@expo/vector-icons';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import { getMobileModuleAccess, salesRequest } from '@/lib/sales-api';

type SalesDeal = {
  id: number;
  title: string;
  value: number;
  currency: string;
  stageName: string;
  stageKind: 'active' | 'won' | 'lost';
  organizationId: number | null;
  organization: { name: string } | null;
  customerLeadCompany: { name: string } | null;
  nextStepDueAt: string | null;
};

type SalesLead = {
  id: number;
  name: string;
  email: string | null;
  cellphone: string | null;
  landline: string | null;
  phone: string | null;
  company: string | null;
  organization: { name: string } | null;
  customerLeadCompany: { name: string } | null;
  status: string;
  source: string | null;
  vehicleCountEstimate: number | null;
  notes: string | null;
};

type FollowUp = {
  id: number;
  dealId: number | null;
  activityType: string;
  subject: string | null;
  nextStep: string | null;
  nextStepDueAt: string;
  organization: { name: string } | null;
  deal: { title: string } | null;
};

type SalesReport = {
  periodStart: string;
  periodEnd: string;
  summary: {
    dealsCreated: number;
    dealsWon: number;
    wonValue: number;
    winRate: number | null;
    activities: number;
    activePipelineValue: number;
    weightedPipelineValue: number;
  };
  stageBreakdown: {
    pipelineName: string;
    stageName: string;
    stageKind: string;
    dealCount: number;
    value: number;
  }[];
};

type SalesView = 'pipeline' | 'leads' | 'followups' | 'insights';
type ActivityType = 'call' | 'meeting' | 'email' | 'whatsapp' | 'site_visit' | 'follow_up' | 'quote_sent';

const ACTIVITY_TYPES: ActivityType[] = ['call', 'meeting', 'email', 'whatsapp', 'site_visit', 'follow_up', 'quote_sent'];

function getSastMonth(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Johannesburg',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}`;
}

function shiftMonth(month: string, offset: number) {
  const [year, value] = month.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, value - 1 + offset, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatCurrency(value: number, currency = 'ZAR') {
  return new Intl.NumberFormat('en-ZA', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(value);
}

function formatSastDate(value: string, withTime = false) {
  return new Intl.DateTimeFormat('en-ZA', {
    timeZone: 'Africa/Johannesburg',
    dateStyle: 'medium',
    ...(withTime ? { timeStyle: 'short' as const } : {}),
  }).format(new Date(value));
}

function formatMonth(month: string) {
  return new Intl.DateTimeFormat('en-ZA', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${month}-01T00:00:00Z`));
}

function formatDueAt(value: Date, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('en-ZA', { ...options, timeZone: 'Africa/Johannesburg' }).format(value);
}

export default function SalesScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [view, setView] = useState<SalesView>('pipeline');
  const [month, setMonth] = useState(getSastMonth);
  const [deals, setDeals] = useState<SalesDeal[]>([]);
  const [leads, setLeads] = useState<SalesLead[]>([]);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [report, setReport] = useState<SalesReport | null>(null);
  const [search, setSearch] = useState('');
  const [hasSalesDeskAccess, setHasSalesDeskAccess] = useState<boolean | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedDeal, setSelectedDeal] = useState<SalesDeal | null>(null);
  const [isLeadFormOpen, setIsLeadFormOpen] = useState(false);
  const [leadName, setLeadName] = useState('');
  const [leadCompany, setLeadCompany] = useState('');
  const [leadEmail, setLeadEmail] = useState('');
  const [leadCellphone, setLeadCellphone] = useState('');
  const [leadLandline, setLeadLandline] = useState('');
  const [leadSource, setLeadSource] = useState('');
  const [leadVehicleCountEstimate, setLeadVehicleCountEstimate] = useState('');
  const [leadNotes, setLeadNotes] = useState('');
  const [isSavingLead, setIsSavingLead] = useState(false);
  const [activityType, setActivityType] = useState<ActivityType>('call');
  const [subject, setSubject] = useState('');
  const [notes, setNotes] = useState('');
  const [nextStep, setNextStep] = useState('');
  const [dueAt, setDueAt] = useState(() => new Date(Date.now() + 24 * 60 * 60 * 1000));
  const [pickerMode, setPickerMode] = useState<'date' | 'time' | null>(null);
  const [isSavingActivity, setIsSavingActivity] = useState(false);

  const loadData = useCallback(async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);
    setError(null);
    try {
      const { hasSalesDeskAccess: allowed } = await getMobileModuleAccess();
      setHasSalesDeskAccess(allowed);
      if (!allowed) return;

      const [dealPayload, leadPayload, calendarPayload, reportPayload] = await Promise.all([
        salesRequest<{ data: SalesDeal[] }>('/deals'),
        salesRequest<{ data: SalesLead[] }>('/leads'),
        salesRequest<{ data: FollowUp[] }>(`/activities/calendar?month=${month}`),
        salesRequest<SalesReport>('/reports?period=monthly'),
      ]);
      setDeals(dealPayload.data);
      setLeads(leadPayload.data);
      setFollowUps(calendarPayload.data);
      setReport(reportPayload);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load SalesDesk.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [month]);

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData]),
  );

  const visibleDeals = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return deals;
    return deals.filter((deal) =>
      deal.title.toLocaleLowerCase().includes(query)
      || (deal.organization?.name ?? deal.customerLeadCompany?.name ?? '').toLocaleLowerCase().includes(query),
    );
  }, [deals, search]);

  const visibleLeads = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return leads;
    return leads.filter((lead) =>
      lead.name.toLocaleLowerCase().includes(query)
      || (lead.company ?? '').toLocaleLowerCase().includes(query)
      || (lead.email ?? '').toLocaleLowerCase().includes(query)
      || (lead.cellphone ?? '').toLocaleLowerCase().includes(query)
      || (lead.landline ?? '').toLocaleLowerCase().includes(query),
    );
  }, [leads, search]);

  const updateDueAt = (event: DateTimePickerEvent, value?: Date) => {
    setPickerMode(null);
    if (event.type === 'set' && value) setDueAt(value);
  };

  const closeActivityForm = () => {
    setSelectedDeal(null);
    setSubject('');
    setNotes('');
    setNextStep('');
    setActivityType('call');
    setPickerMode(null);
  };

  const saveActivity = async () => {
    if (!selectedDeal) return;
    const needsFollowUp = selectedDeal.stageKind === 'active';
    if (!subject.trim()) {
      Alert.alert('Add a subject', 'Enter a short summary for this activity.');
      return;
    }
    if (needsFollowUp && !nextStep.trim()) {
      Alert.alert('Add a next step', 'Active deals need a next step and follow-up date.');
      return;
    }

    setIsSavingActivity(true);
    try {
      await salesRequest('/activities', {
        method: 'POST',
        body: JSON.stringify({
          dealId: selectedDeal.id,
          ...(selectedDeal.organizationId ? { organizationId: selectedDeal.organizationId } : {}),
          activityType,
          subject: subject.trim(),
          notes: notes.trim() || null,
          durationMinutes: 0,
          nextStep: nextStep.trim() || null,
          nextStepDueAt: nextStep.trim() ? dueAt.toISOString() : null,
        }),
      });
      closeActivityForm();
      await loadData(true);
      Alert.alert('Activity saved', 'The activity and follow-up have been added to this deal.');
    } catch (saveError) {
      Alert.alert('Could not save activity', saveError instanceof Error ? saveError.message : 'Please try again.');
    } finally {
      setIsSavingActivity(false);
    }
  };

  const saveLead = async () => {
    if (!leadName.trim() || !leadCompany.trim()) {
      Alert.alert('Lead details required', 'Enter the contact person and Customer Lead company before saving.');
      return;
    }
    if (leadVehicleCountEstimate !== '' && (!Number.isSafeInteger(Number(leadVehicleCountEstimate)) || Number(leadVehicleCountEstimate) < 0)) {
      Alert.alert('Invalid vehicle estimate', 'Enter a whole number of zero or more.');
      return;
    }
    setIsSavingLead(true);
    try {
      await salesRequest('/leads', {
        method: 'POST',
        body: JSON.stringify({
          name: leadName.trim(),
          company: leadCompany.trim(),
          email: leadEmail.trim() || null,
          cellphone: leadCellphone.trim() || null,
          landline: leadLandline.trim() || null,
          source: leadSource.trim() || null,
          vehicleCountEstimate: leadVehicleCountEstimate === '' ? null : Number(leadVehicleCountEstimate),
          notes: leadNotes.trim() || null,
        }),
      });
      setIsLeadFormOpen(false);
      setLeadName('');
      setLeadCompany('');
      setLeadEmail('');
      setLeadCellphone('');
      setLeadLandline('');
      setLeadSource('');
      setLeadVehicleCountEstimate('');
      setLeadNotes('');
      await loadData(true);
      Alert.alert('Lead added', 'The lead has been assigned to your account.');
    } catch (saveError) {
      Alert.alert('Could not add lead', saveError instanceof Error ? saveError.message : 'Please try again.');
    } finally {
      setIsSavingLead(false);
    }
  };

  const segmentedButton = (key: SalesView, label: string, icon: React.ComponentProps<typeof Feather>['name']) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityState={{ selected: view === key }}
      onPress={() => setView(key)}
      style={[
        styles.segment,
        { backgroundColor: view === key ? colors.primary : colors.card, borderColor: colors.border },
      ]}
    >
      <Feather name={icon} size={15} color={view === key ? colors.primaryForeground : colors.mutedForeground} />
      <Text style={{ color: view === key ? colors.primaryForeground : colors.mutedForeground, fontFamily: 'Inter_600SemiBold', fontSize: 12 }}>
        {label}
      </Text>
    </Pressable>
  );

  if (isLoading) {
    return <View style={[styles.center, { backgroundColor: colors.background }]}><ActivityIndicator color={colors.primary} /></View>;
  }

  if (hasSalesDeskAccess !== true) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background, padding: 28 }]}>
        <Feather name="lock" size={30} color={colors.mutedForeground} />
        <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
          {hasSalesDeskAccess === false ? 'SalesDesk access required' : 'Unable to verify SalesDesk access'}
        </Text>
        <Text style={[styles.muted, { color: colors.mutedForeground, textAlign: 'center' }]}>
          {hasSalesDeskAccess === false
            ? 'This mobile CRM is available only to agents enabled as salespeople.'
            : error ?? 'Confirm your connection and sign in again.'}
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: Math.max(insets.top, 12) }]}>
      <View style={styles.header}>
        <View>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>SALESDESK</Text>
          <Text style={[styles.title, { color: colors.foreground }]}>
            {view === 'pipeline' ? 'My pipeline' : view === 'leads' ? 'My leads' : view === 'followups' ? 'Follow-ups' : 'Insights'}
          </Text>
        </View>
        <View style={styles.headerActions}>
          {view === 'leads' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add lead"
              onPress={() => setIsLeadFormOpen(true)}
              style={[styles.refreshButton, { backgroundColor: colors.primary, borderColor: colors.primary }]}
            >
              <Feather name="plus" size={20} color={colors.primaryForeground} />
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh SalesDesk"
            onPress={() => void loadData(true)}
            style={[styles.refreshButton, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <Feather name="refresh-cw" size={18} color={colors.primary} />
          </Pressable>
        </View>
      </View>

      <View style={styles.segmentRow}>
        {segmentedButton('pipeline', 'Pipeline', 'briefcase')}
        {segmentedButton('leads', 'Leads', 'user-plus')}
        {segmentedButton('followups', 'Follow-ups', 'calendar')}
        {segmentedButton('insights', 'Insights', 'bar-chart-2')}
      </View>

      {error ? (
        <Pressable onPress={() => void loadData(true)} style={[styles.errorBox, { backgroundColor: colors.card, borderColor: colors.destructive }]}>
          <Text style={{ color: colors.destructive, fontFamily: 'Inter_500Medium' }}>{error}</Text>
          <Text style={{ color: colors.mutedForeground, marginTop: 6, fontSize: 12 }}>Tap to retry.</Text>
        </Pressable>
      ) : null}

      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.contentContainer, { paddingBottom: insets.bottom + 28 }]}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => void loadData(true)} tintColor={colors.primary} />}
      >
        {view === 'pipeline' ? (
          <>
            <View style={[styles.summaryCard, { backgroundColor: colors.primary }]}>
              <Text style={styles.summaryLabel}>Active pipeline value</Text>
              <Text style={styles.summaryValue}>
                {formatCurrency(deals.filter((deal) => deal.stageKind === 'active').reduce((total, deal) => total + deal.value, 0))}
              </Text>
              <Text style={styles.summaryCaption}>{deals.length} deals assigned to you</Text>
            </View>
            <View style={[styles.searchBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Feather name="search" size={17} color={colors.mutedForeground} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search deals or customers"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.searchInput, { color: colors.foreground }]}
                returnKeyType="search"
              />
              {search ? <Pressable onPress={() => setSearch('')}><Feather name="x" size={17} color={colors.mutedForeground} /></Pressable> : null}
            </View>
            {visibleDeals.length ? visibleDeals.map((deal) => (
              <View key={deal.id} style={[styles.dealCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={styles.dealTop}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={[styles.dealTitle, { color: colors.foreground }]}>{deal.title}</Text>
                    <Text style={[styles.muted, { color: colors.mutedForeground }]}>{deal.organization?.name ?? deal.customerLeadCompany?.name ?? 'Customer Lead'}</Text>
                  </View>
                  <Text style={[styles.dealValue, { color: colors.foreground }]}>{formatCurrency(deal.value, deal.currency)}</Text>
                </View>
                <View style={styles.dealBottom}>
                  <View style={[styles.stagePill, { backgroundColor: colors.accent }]}>
                    <Text style={{ color: colors.accentForeground, fontFamily: 'Inter_600SemiBold', fontSize: 11 }}>{deal.stageName}</Text>
                  </View>
                  {deal.nextStepDueAt ? (
                    <Text style={[styles.muted, { color: colors.mutedForeground, fontSize: 11 }]}>
                      Due {formatSastDate(deal.nextStepDueAt)}
                    </Text>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setSelectedDeal(deal)}
                    style={[styles.logButton, { backgroundColor: colors.secondary }]}
                  >
                    <Feather name="plus" size={14} color={colors.secondaryForeground} />
                    <Text style={{ color: colors.secondaryForeground, fontFamily: 'Inter_600SemiBold', fontSize: 11 }}>Log activity</Text>
                  </Pressable>
                </View>
              </View>
            )) : (
              <EmptyState title={search ? 'No matching deals' : 'No deals in your pipeline'} colors={colors} />
            )}
          </>
        ) : null}

        {view === 'leads' ? (
          <>
            <View style={[styles.searchBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Feather name="search" size={17} color={colors.mutedForeground} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search leads"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.searchInput, { color: colors.foreground }]}
                returnKeyType="search"
              />
              {search ? <Pressable onPress={() => setSearch('')}><Feather name="x" size={17} color={colors.mutedForeground} /></Pressable> : null}
            </View>
            {visibleLeads.length ? visibleLeads.map((lead) => (
              <View key={lead.id} style={[styles.dealCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={styles.dealTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.dealTitle, { color: colors.foreground }]}>{lead.name}</Text>
                    <Text style={[styles.muted, { color: colors.mutedForeground }]}>{lead.organization?.name ?? lead.customerLeadCompany?.name ?? lead.company ?? 'Individual lead'}</Text>
                    {lead.cellphone || lead.landline ? <Text style={[styles.muted, { color: colors.mutedForeground }]}>{[lead.cellphone && `Cell: ${lead.cellphone}`, lead.landline && `Landline: ${lead.landline}`].filter(Boolean).join(' · ')}</Text> : null}
                    {lead.source || lead.vehicleCountEstimate !== null ? <Text style={[styles.muted, { color: colors.mutedForeground }]}>{[lead.source && `Source: ${lead.source}`, lead.vehicleCountEstimate !== null && `${lead.vehicleCountEstimate} vehicles estimated`].filter(Boolean).join(' · ')}</Text> : null}
                  </View>
                  <View style={[styles.stagePill, { backgroundColor: colors.accent }]}>
                    <Text style={{ color: colors.accentForeground, fontFamily: 'Inter_600SemiBold', fontSize: 11 }}>
                      {lead.status.replace('_', ' ')}
                    </Text>
                  </View>
                </View>
                {lead.email || lead.phone ? (
                  <Text style={[styles.muted, { color: colors.mutedForeground }]}>
                    {[lead.email, lead.phone].filter(Boolean).join(' · ')}
                  </Text>
                ) : null}
              </View>
            )) : <EmptyState title={search ? 'No matching leads' : 'No leads yet. Add a lead to get started.'} colors={colors} />}
          </>
        ) : null}

        {view === 'followups' ? (
          <>
            <View style={[styles.monthBar, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Pressable accessibilityLabel="Previous month" onPress={() => setMonth((value) => shiftMonth(value, -1))} style={styles.monthArrow}>
                <Feather name="chevron-left" size={20} color={colors.primary} />
              </Pressable>
              <Text style={[styles.monthTitle, { color: colors.foreground }]}>{formatMonth(month)}</Text>
              <Pressable accessibilityLabel="Next month" onPress={() => setMonth((value) => shiftMonth(value, 1))} style={styles.monthArrow}>
                <Feather name="chevron-right" size={20} color={colors.primary} />
              </Pressable>
            </View>
            <Text style={[styles.muted, { color: colors.mutedForeground, marginBottom: 8 }]}>
              Follow-up reminders for this month · South Africa time
            </Text>
            {followUps.length ? followUps.map((item) => (
              <View key={item.id} style={[styles.followUpCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={[styles.dateIcon, { backgroundColor: colors.accent }]}>
                  <Feather name={item.activityType === 'meeting' ? 'users' : 'check-circle'} size={17} color={colors.accentForeground} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.dealTitle, { color: colors.foreground }]}>{item.nextStep || item.subject || 'Follow up'}</Text>
                  <Text style={[styles.muted, { color: colors.mutedForeground }]}>
                    {item.organization?.name ?? deals.find((deal) => deal.id === item.dealId)?.customerLeadCompany?.name ?? 'Customer'}{item.deal?.title ? ` · ${item.deal.title}` : ''}
                  </Text>
                  <Text style={[styles.dueText, { color: colors.primary }]}>{formatSastDate(item.nextStepDueAt, true)}</Text>
                </View>
              </View>
            )) : <EmptyState title="No follow-ups scheduled this month" colors={colors} />}
          </>
        ) : null}

        {view === 'insights' ? (
          report ? (
            <>
              <Text style={[styles.periodLabel, { color: colors.mutedForeground }]}>
                {report.periodStart} – {report.periodEnd} · SAST
              </Text>
              <View style={styles.metricsGrid}>
                <MetricCard label="Activities" value={String(report.summary.activities)} colors={colors} />
                <MetricCard label="Deals won" value={String(report.summary.dealsWon)} colors={colors} />
                <MetricCard label="Won value" value={formatCurrency(report.summary.wonValue)} colors={colors} />
                <MetricCard label="Win rate" value={report.summary.winRate === null ? '—' : `${Math.round(report.summary.winRate * 100)}%`} colors={colors} />
              </View>
              <View style={[styles.insightCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Pipeline by stage</Text>
                {report.stageBreakdown.filter((stage) => stage.stageKind === 'active').map((stage) => (
                  <View key={`${stage.pipelineName}-${stage.stageName}`} style={styles.stageRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.stageName, { color: colors.foreground }]}>{stage.stageName}</Text>
                      <Text style={[styles.muted, { color: colors.mutedForeground, fontSize: 11 }]}>{stage.dealCount} deals</Text>
                    </View>
                    <Text style={[styles.stageValue, { color: colors.foreground }]}>{formatCurrency(stage.value)}</Text>
                  </View>
                ))}
                {!report.stageBreakdown.some((stage) => stage.stageKind === 'active') ? (
                  <Text style={[styles.muted, { color: colors.mutedForeground }]}>No active pipeline data.</Text>
                ) : null}
              </View>
              <View style={[styles.summaryCard, { backgroundColor: colors.secondary }]}>
                <Text style={[styles.secondarySummaryLabel, { color: colors.secondaryForeground }]}>Weighted open pipeline</Text>
                <Text style={[styles.secondarySummaryValue, { color: colors.secondaryForeground }]}>
                  {formatCurrency(report.summary.weightedPipelineValue)}
                </Text>
              </View>
            </>
          ) : <EmptyState title="Insights are not available yet" colors={colors} />
        ) : null}
      </ScrollView>

      <Modal visible={selectedDeal !== null} transparent animationType="slide" onRequestClose={closeActivityForm}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.background, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Log activity</Text>
                <Text style={[styles.muted, { color: colors.mutedForeground }]} numberOfLines={1}>
                  {selectedDeal?.title}
                </Text>
              </View>
              <Pressable accessibilityLabel="Close activity form" onPress={closeActivityForm} style={styles.closeButton}>
                <Feather name="x" size={21} color={colors.mutedForeground} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={[styles.inputLabel, { color: colors.foreground }]}>Activity type</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.typeRow}>
                {ACTIVITY_TYPES.map((type) => (
                  <Pressable
                    key={type}
                    onPress={() => setActivityType(type)}
                    style={[styles.typeChip, { backgroundColor: activityType === type ? colors.primary : colors.card, borderColor: colors.border }]}
                  >
                    <Text style={{ color: activityType === type ? colors.primaryForeground : colors.foreground, fontFamily: 'Inter_500Medium', fontSize: 12 }}>
                      {type.replace('_', ' ')}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
              <Text style={[styles.inputLabel, { color: colors.foreground }]}>Subject</Text>
              <TextInput
                value={subject}
                onChangeText={setSubject}
                placeholder="What happened?"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.formInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
              />
              <Text style={[styles.inputLabel, { color: colors.foreground }]}>Notes (optional)</Text>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder="Add context"
                placeholderTextColor={colors.mutedForeground}
                multiline
                style={[styles.formInput, styles.notesInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
              />
              {selectedDeal?.stageKind === 'active' ? (
                <>
                  <Text style={[styles.inputLabel, { color: colors.foreground }]}>Next step (required for active deals)</Text>
                  <TextInput
                    value={nextStep}
                    onChangeText={setNextStep}
                    placeholder="e.g. Send updated quote"
                    placeholderTextColor={colors.mutedForeground}
                    style={[styles.formInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
                  />
                  <Text style={[styles.inputLabel, { color: colors.foreground }]}>Follow-up due</Text>
                  <View style={styles.pickerButtonRow}>
                    <Pressable onPress={() => setPickerMode('date')} style={[styles.pickerButton, { backgroundColor: colors.card, borderColor: colors.border }]}>
                      <Feather name="calendar" size={15} color={colors.primary} />
                      <Text style={[styles.pickerText, { color: colors.foreground }]}>{formatDueAt(dueAt, { dateStyle: 'medium' })}</Text>
                    </Pressable>
                    <Pressable onPress={() => setPickerMode('time')} style={[styles.pickerButton, { backgroundColor: colors.card, borderColor: colors.border }]}>
                      <Feather name="clock" size={15} color={colors.primary} />
                      <Text style={[styles.pickerText, { color: colors.foreground }]}>{formatDueAt(dueAt, { hour: '2-digit', minute: '2-digit' })}</Text>
                    </Pressable>
                  </View>
                  {pickerMode ? (
                    <DateTimePicker
                      value={dueAt}
                      mode={pickerMode}
                      display="default"
                      onChange={updateDueAt}
                      minimumDate={pickerMode === 'date' ? new Date() : undefined}
                    />
                  ) : null}
                </>
              ) : null}
              <Pressable
                disabled={isSavingActivity}
                onPress={() => void saveActivity()}
                style={[styles.saveButton, { backgroundColor: colors.primary }, isSavingActivity && { opacity: 0.6 }]}
              >
                {isSavingActivity ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={styles.saveButtonText}>Save activity</Text>}
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={isLeadFormOpen} transparent animationType="slide" onRequestClose={() => setIsLeadFormOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.background, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Add a lead</Text>
                <Text style={[styles.muted, { color: colors.mutedForeground }]}>Prospect only; a customer is created when its deal is Won.</Text>
              </View>
              <Pressable accessibilityLabel="Close lead form" onPress={() => setIsLeadFormOpen(false)} style={styles.closeButton}>
                <Feather name="x" size={21} color={colors.mutedForeground} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={[styles.inputLabel, { color: colors.foreground }]}>Company / Customer Lead company *</Text>
              <TextInput
                value={leadCompany}
                onChangeText={setLeadCompany}
                placeholder="Company name"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.formInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
              />
              <Text style={[styles.inputLabel, { color: colors.foreground }]}>Contact person *</Text>
              <TextInput
                value={leadName}
                onChangeText={setLeadName}
                placeholder="Contact person"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.formInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
              />
              <Text style={[styles.inputLabel, { color: colors.foreground }]}>Email</Text>
              <TextInput
                value={leadEmail}
                onChangeText={setLeadEmail}
                placeholder="name@example.com"
                placeholderTextColor={colors.mutedForeground}
                keyboardType="email-address"
                autoCapitalize="none"
                style={[styles.formInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
              />
              <Text style={[styles.inputLabel, { color: colors.foreground }]}>Cellphone</Text>
              <TextInput
                value={leadCellphone}
                onChangeText={setLeadCellphone}
                placeholder="Cellphone number"
                placeholderTextColor={colors.mutedForeground}
                keyboardType="phone-pad"
                style={[styles.formInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
              />
              <Text style={[styles.inputLabel, { color: colors.foreground }]}>Landline</Text>
              <TextInput
                value={leadLandline}
                onChangeText={setLeadLandline}
                placeholder="Landline number"
                placeholderTextColor={colors.mutedForeground}
                keyboardType="phone-pad"
                style={[styles.formInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
              />
              <Text style={[styles.inputLabel, { color: colors.foreground }]}>Source</Text>
              <TextInput
                value={leadSource}
                onChangeText={setLeadSource}
                placeholder="Website, referral, event…"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.formInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
              />
              <Text style={[styles.inputLabel, { color: colors.foreground }]}>Vehicle count estimate</Text>
              <TextInput
                value={leadVehicleCountEstimate}
                onChangeText={setLeadVehicleCountEstimate}
                placeholder="Optional"
                placeholderTextColor={colors.mutedForeground}
                keyboardType="number-pad"
                style={[styles.formInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
              />
              <Text style={[styles.inputLabel, { color: colors.foreground }]}>Notes</Text>
              <TextInput
                value={leadNotes}
                onChangeText={setLeadNotes}
                placeholder="Lead notes"
                placeholderTextColor={colors.mutedForeground}
                multiline
                textAlignVertical="top"
                style={[styles.formInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border, minHeight: 88 }]}
              />
              <Pressable
                disabled={isSavingLead}
                onPress={() => void saveLead()}
                style={[styles.saveButton, { backgroundColor: colors.primary }, isSavingLead && { opacity: 0.6 }]}
              >
                {isSavingLead ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={styles.saveButtonText}>Save lead</Text>}
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function EmptyState({ title, colors }: { title: string; colors: ReturnType<typeof useColors> }) {
  return (
    <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Feather name="inbox" size={24} color={colors.mutedForeground} />
      <Text style={[styles.muted, { color: colors.mutedForeground, marginTop: 10, textAlign: 'center' }]}>{title}</Text>
    </View>
  );
}

function MetricCard({ label, value, colors }: { label: string; value: string; colors: ReturnType<typeof useColors> }) {
  return (
    <View style={[styles.metricCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.muted, { color: colors.mutedForeground, fontSize: 11 }]}>{label}</Text>
      <Text style={[styles.metricValue, { color: colors.foreground }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingTop: 8, paddingBottom: 14 },
  headerActions: { flexDirection: 'row', gap: 8 },
  eyebrow: { fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 1.2, marginBottom: 4 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 26 },
  refreshButton: { width: 42, height: 42, borderRadius: 13, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  segmentRow: { flexDirection: 'row', gap: 7, paddingHorizontal: 16, paddingBottom: 12 },
  segment: { flex: 1, height: 40, borderWidth: 1, borderRadius: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  content: { flex: 1 },
  contentContainer: { paddingHorizontal: 16, gap: 11 },
  errorBox: { marginHorizontal: 16, marginBottom: 8, padding: 12, borderWidth: 1, borderRadius: 10 },
  summaryCard: { borderRadius: 16, padding: 18, marginBottom: 2 },
  summaryLabel: { color: 'rgba(255,255,255,0.82)', fontFamily: 'Inter_500Medium', fontSize: 12 },
  summaryValue: { color: '#FFFFFF', fontFamily: 'Inter_700Bold', fontSize: 27, marginTop: 5 },
  summaryCaption: { color: 'rgba(255,255,255,0.82)', fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 4 },
  secondarySummaryLabel: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  secondarySummaryValue: { fontFamily: 'Inter_700Bold', fontSize: 24, marginTop: 6 },
  searchBox: { height: 46, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 13, paddingVertical: 8 },
  dealCard: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 12 },
  dealTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  dealTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 14, marginBottom: 4 },
  dealValue: { fontFamily: 'Inter_700Bold', fontSize: 13 },
  dealBottom: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  stagePill: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 20 },
  logButton: { marginLeft: 'auto', paddingHorizontal: 9, paddingVertical: 7, borderRadius: 9, flexDirection: 'row', alignItems: 'center', gap: 4 },
  muted: { fontFamily: 'Inter_400Regular', fontSize: 12 },
  monthBar: { borderWidth: 1, borderRadius: 13, minHeight: 48, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 },
  monthArrow: { height: 44, width: 48, alignItems: 'center', justifyContent: 'center' },
  monthTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 15 },
  followUpCard: { borderWidth: 1, borderRadius: 13, padding: 13, flexDirection: 'row', alignItems: 'center', gap: 11 },
  dateIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  dueText: { fontFamily: 'Inter_600SemiBold', fontSize: 11, marginTop: 5 },
  periodLabel: { fontFamily: 'Inter_500Medium', fontSize: 11, textAlign: 'right', marginBottom: 1 },
  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  metricCard: { width: '48%', flexGrow: 1, minHeight: 82, borderWidth: 1, borderRadius: 13, padding: 12, justifyContent: 'space-between' },
  metricValue: { fontFamily: 'Inter_700Bold', fontSize: 18, marginTop: 8 },
  insightCard: { borderWidth: 1, borderRadius: 14, padding: 15, gap: 13 },
  sectionTitle: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  stageRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#D9E2EF', paddingTop: 10 },
  stageName: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  stageValue: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  emptyCard: { minHeight: 135, borderWidth: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center', padding: 20 },
  emptyTitle: { fontFamily: 'Inter_700Bold', fontSize: 17, marginTop: 12, marginBottom: 6 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  modalCard: { maxHeight: '92%', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 18, paddingTop: 18 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  closeButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  inputLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 12, marginTop: 9, marginBottom: 7 },
  typeRow: { gap: 7, paddingVertical: 2 },
  typeChip: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 11, paddingVertical: 8 },
  formInput: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontFamily: 'Inter_400Regular', fontSize: 13 },
  notesInput: { minHeight: 72, textAlignVertical: 'top', paddingTop: 11 },
  pickerButtonRow: { flexDirection: 'row', gap: 8 },
  pickerButton: { flex: 1, minHeight: 42, borderWidth: 1, borderRadius: 10, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 7 },
  pickerText: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  saveButton: { minHeight: 48, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginTop: 20, marginBottom: 8 },
  saveButtonText: { color: '#FFFFFF', fontFamily: 'Inter_600SemiBold', fontSize: 14 },
});
