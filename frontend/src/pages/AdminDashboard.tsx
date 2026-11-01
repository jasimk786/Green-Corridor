import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Ambulance,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Clock3,
  RefreshCw,
  ShieldAlert,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Link } from 'react-router-dom';
import { DashboardLayout } from '@/components/layouts/DashboardLayout';
import { adminApi, adminExtApi } from '@/services/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface RecordItem {
  id?: string;
  name?: string;
  email?: string;
  phone?: string;
  address?: string;
  registrationNumber?: string;
  status?: string;
  role?: string;
  module?: string;
  action?: string;
  timestamp?: string | number;
  createdAt?: string | number;
  hospitalId?: string;
  hospitalName?: string;
  emergencyActive?: boolean;
  emergency_active?: boolean;
}

interface LiveResponse extends RecordItem {
  tripId?: string;
  hospitalAddress?: string;
  destination?: string | { latitude?: number; longitude?: number };
  driver?: { id?: string; name?: string; ambulanceNumber?: string } | null;
  route?: {
    etaMin?: number | string;
    currentEtaMin?: number | string;
    plannedEtaMin?: number | string;
    predictedEtaMin?: number | string;
  };
}

interface DashboardData {
  hospitals: RecordItem[];
  officers: RecordItem[];
  ambulances: RecordItem[];
  drivers: RecordItem[];
  tmcUsers: RecordItem[];
  live: LiveResponse[];
  trips: RecordItem[];
  devices: RecordItem[];
  audit: RecordItem[];
}

interface Metric {
  label: string;
  value: number | string;
  detail: string;
  icon: LucideIcon;
  tone: 'navy' | 'emergency' | 'warning' | 'success';
}

const EMPTY_DATA: DashboardData = {
  hospitals: [],
  officers: [],
  ambulances: [],
  drivers: [],
  tmcUsers: [],
  live: [],
  trips: [],
  devices: [],
  audit: [],
};

const asRecords = (value: unknown): RecordItem[] => Array.isArray(value) ? value as RecordItem[] : [];
const asLiveResponses = (value: unknown): LiveResponse[] => Array.isArray(value) ? value as LiveResponse[] : [];

type LiveFeedState = 'checking' | 'connected' | 'unavailable';

const getEmergencyFlag = (item: LiveResponse): boolean | undefined => {
  if (typeof item.emergency_active === 'boolean') return item.emergency_active;
  if (typeof item.emergencyActive === 'boolean') return item.emergencyActive;
  return undefined;
};

const getEta = (response: LiveResponse): { label: string; minutes: number } | undefined => {
  const candidates = [
    { label: 'Current ETA', value: response.route?.currentEtaMin },
    { label: 'Route ETA', value: response.route?.etaMin },
    { label: 'Predicted ETA', value: response.route?.predictedEtaMin },
    { label: 'Planned ETA', value: response.route?.plannedEtaMin },
  ];

  for (const candidate of candidates) {
    if (candidate.value === undefined || candidate.value === null || candidate.value === '') continue;
    const minutes = Number(candidate.value);
    if (Number.isFinite(minutes)) return { label: candidate.label, minutes };
  }
  return undefined;
};

const parseRecordTimestamp = (raw: string | number): number | undefined => {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return undefined;
    return raw < 1_000_000_000_000 ? raw * 1000 : raw;
  }

  const numericTimestamp = Number(raw);
  if (raw.trim() !== '' && Number.isFinite(numericTimestamp)) {
    return numericTimestamp < 1_000_000_000_000 ? numericTimestamp * 1000 : numericTimestamp;
  }

  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const getRecordTime = (record: RecordItem): number => {
  const raw = record.timestamp ?? record.createdAt;
  if (raw === undefined || raw === null || raw === '') return 0;
  return parseRecordTimestamp(raw) ?? 0;
};

const formatRecordTime = (record: RecordItem): string => {
  const raw = record.timestamp ?? record.createdAt;
  if (raw === undefined || raw === null || raw === '') return 'Timestamp not provided';
  const parsed = parseRecordTimestamp(raw);
  if (parsed === undefined) return String(raw);
  return new Date(parsed).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

const toneStyles: Record<Metric['tone'], string> = {
  navy: 'bg-primary/10 text-primary',
  emergency: 'bg-destructive/10 text-destructive',
  warning: 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  success: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
};

const AdminDashboard: React.FC = () => {
  const [data, setData] = useState<DashboardData>(EMPTY_DATA);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [liveFeedState, setLiveFeedState] = useState<LiveFeedState>('checking');
  const [lastSuccessfulSync, setLastSuccessfulSync] = useState<number | null>(null);

  const loadDashboard = async () => {
    setIsRefreshing(true);
    setLiveFeedState('checking');

    try {
      const liveRequest = adminApi.getLiveAmbulances()
        .then((value) => {
          const syncedAt = Date.now();
          setLiveFeedState('connected');
          setLastSuccessfulSync(syncedAt);
          setData((previous) => ({ ...previous, live: asLiveResponses(value) }));
          return { value, syncedAt };
        })
        .catch((error: unknown) => {
          setLiveFeedState('unavailable');
          throw error;
        });
      const results = await Promise.allSettled([
        adminExtApi.getHospitals(),
        adminExtApi.getMedicalOfficers(),
        adminExtApi.getAmbulances(),
        adminApi.getApprovedDrivers(),
        adminApi.getTmcUsers(),
        liveRequest,
        adminApi.getTripLogs(),
        adminApi.getHardwareDevices(),
        adminExtApi.getAuditLogs(),
      ]);
      const [hospitals, officers, ambulances, drivers, tmcUsers, live, trips, devices, audit] = results;

      setData((previous) => ({
        hospitals: hospitals.status === 'fulfilled' ? asRecords(hospitals.value) : previous.hospitals,
        officers: officers.status === 'fulfilled' ? asRecords(officers.value) : previous.officers,
        ambulances: ambulances.status === 'fulfilled' ? asRecords(ambulances.value) : previous.ambulances,
        drivers: drivers.status === 'fulfilled' ? asRecords(drivers.value) : previous.drivers,
        tmcUsers: tmcUsers.status === 'fulfilled' ? asRecords(tmcUsers.value) : previous.tmcUsers,
        live: live.status === 'fulfilled' ? asLiveResponses(live.value.value) : previous.live,
        trips: trips.status === 'fulfilled' ? asRecords(trips.value) : previous.trips,
        devices: devices.status === 'fulfilled' ? asRecords(devices.value) : previous.devices,
        audit: audit.status === 'fulfilled' ? asRecords(audit.value) : previous.audit,
      }));

      if (live.status === 'fulfilled') {
        setLiveFeedState('connected');
        setLastSuccessfulSync(live.value.syncedAt);
      } else {
        setLiveFeedState('unavailable');
      }
    } catch {
      setLiveFeedState('unavailable');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, []);

  const { hospitals, officers, ambulances, drivers, tmcUsers, live, trips, devices, audit } = data;
  const activeTrips = trips.filter((trip) =>
    String(trip.status || '').toUpperCase() === 'ACTIVE' || Boolean(trip.emergencyActive ?? trip.emergency_active)
  );
  const emergencyResponses = live.filter((response) => getEmergencyFlag(response) === true).length;
  const fleetStatusData = useMemo(() => {
    const statusCounts = new Map<string, number>();
    ambulances.forEach((ambulance) => {
      const status = ambulance.status?.trim() || 'Not reported';
      statusCounts.set(status, (statusCounts.get(status) || 0) + 1);
    });
    return Array.from(statusCounts, ([name, value]) => ({ name, value }));
  }, [ambulances]);
  const recentRecords = useMemo(() => [
    ...audit.map((item, index) => ({ item, type: 'Audit', key: `audit-${item.id || index}` })),
    ...trips.map((item, index) => ({ item, type: 'Trip', key: `trip-${item.id || index}` })),
  ].sort((a, b) => getRecordTime(b.item) - getRecordTime(a.item)).slice(0, 8), [audit, trips]);

  const metrics: Metric[] = [
    {
      label: liveFeedState === 'connected' ? 'Units reporting' : 'Units in last successful feed',
      value: lastSuccessfulSync === null ? '—' : live.length,
      detail: lastSuccessfulSync === null
        ? 'No successful live sync yet'
        : liveFeedState === 'connected'
          ? 'From the latest successful live-ambulance response'
          : 'From the last successful feed; current status is not confirmed',
      icon: Ambulance,
      tone: 'navy',
    },
    {
      label: 'Emergency flags',
      value: lastSuccessfulSync === null ? '—' : emergencyResponses,
      detail: lastSuccessfulSync === null
        ? 'No successful live sync yet'
        : liveFeedState === 'connected'
          ? 'Reported emergency-active by the latest live feed'
          : 'From the last successful feed; current status is not confirmed',
      icon: ShieldAlert,
      tone: 'emergency',
    },
    {
      label: 'Active trip records',
      value: isLoading ? '—' : activeTrips.length,
      detail: 'Trip-log records marked active or emergency-active',
      icon: Activity,
      tone: 'warning',
    },
    {
      label: 'Fleet units',
      value: isLoading ? '—' : ambulances.length,
      detail: 'Ambulance records returned by the API',
      icon: CheckCircle2,
      tone: 'success',
    },
  ];

  const liveFeedLabel = liveFeedState === 'connected'
    ? 'Live feed responding'
    : liveFeedState === 'unavailable'
      ? 'Live feed unavailable'
      : 'Checking live feed';
  const liveFeedIcon = liveFeedState === 'connected' ? Wifi : liveFeedState === 'unavailable' ? WifiOff : RefreshCw;
  const LiveFeedIcon = liveFeedIcon;
  const syncDate = lastSuccessfulSync === null ? null : new Date(lastSuccessfulSync);

  const systemRecords = [
    { name: 'Hospitals', total: hospitals.length },
    { name: 'Medical officers', total: officers.length },
    { name: 'Ambulances', total: ambulances.length },
    { name: 'Drivers', total: drivers.length },
    { name: 'TMC users', total: tmcUsers.length },
    { name: 'Devices', total: devices.length },
  ];
  const fleetColors = ['#0f172a', '#0f766e', '#b45309', '#64748b', '#7c3aed', '#b91c1c'];

  return (
    <DashboardLayout role="admin">
      <main className="flex flex-col gap-6 pb-8">
        <header className="rounded-xl border border-slate-800 bg-slate-950 p-5 text-white shadow-sm sm:p-6">
          <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
            <div>
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-300">
                <span className="h-2 w-2 rounded-full bg-slate-300" aria-hidden="true" />
                Green Corridor · Admin operations
              </div>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Operations overview</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300">
                Live response activity and system records from connected Green Corridor services.
              </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="min-w-60 rounded-lg border border-white/15 bg-white/5 px-4 py-3" aria-live="polite">
                <div className="flex items-center gap-2">
                  <LiveFeedIcon className={`size-4 ${liveFeedState === 'connected' ? 'text-emerald-300' : liveFeedState === 'unavailable' ? 'text-rose-300' : 'animate-spin text-slate-300'}`} aria-hidden="true" />
                  <span className="text-sm font-semibold">{liveFeedLabel}</span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-300">
                  <Clock3 className="size-3.5" aria-hidden="true" />
                  <span>Last successful sync: </span>
                  {syncDate ? (
                    <time dateTime={syncDate.toISOString()}>{syncDate.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>
                  ) : <span>Not yet synced</span>}
                </div>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" className="border-white/25 bg-white/5 text-white hover:bg-white/10 hover:text-white" onClick={() => void loadDashboard()} disabled={isRefreshing}>
                  <RefreshCw className={`size-4 ${isRefreshing ? 'animate-spin' : ''}`} data-icon="inline-start" aria-hidden="true" />
                  Refresh
                </Button>
                <Button asChild className="bg-white text-slate-950 hover:bg-slate-100">
                  <Link to="/admin/tracking">
                    Open tracking
                    <ArrowUpRight className="size-4" data-icon="inline-end" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </div>
          </div>
        </header>

        <section aria-labelledby="operations-kpis" className="flex flex-col gap-3">
          <div className="flex items-end justify-between gap-3">
            <div>
              <h2 id="operations-kpis" className="text-base font-semibold text-slate-900 dark:text-slate-100">Operational snapshot</h2>
              <p className="mt-1 text-sm text-muted-foreground">Counts use records returned by connected Green Corridor services.</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {metrics.map(({ label, value, detail, icon: Icon, tone }) => (
              <Card key={label} className="border-slate-200 shadow-sm dark:border-slate-800">
                <CardContent className="flex items-start gap-4 p-5">
                  <div className={`flex size-11 shrink-0 items-center justify-center rounded-lg ${toneStyles[tone]}`}>
                    <Icon className="size-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-muted-foreground">{label}</p>
                    <p className="mt-1 text-3xl font-semibold tabular-nums text-slate-950 dark:text-slate-50">{value}</p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">{detail}</p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        <section aria-labelledby="active-responses" className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <h2 id="active-responses" className="text-base font-semibold text-slate-900 dark:text-slate-100">Active responses</h2>
                <Badge variant="outline" className="tabular-nums">{lastSuccessfulSync === null ? '—' : live.length}</Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                {liveFeedState !== 'connected' && lastSuccessfulSync !== null
                  ? 'Showing the last successful feed snapshot; current unit status is not confirmed.'
                  : 'Unit, destination, ETA, and emergency details reported by the live-ambulance API.'}
              </p>
            </div>
            <Button asChild variant="link" className="h-auto justify-start px-0 text-primary">
              <Link to="/admin/tracking">View tracking map <ArrowUpRight className="size-4" data-icon="inline-end" aria-hidden="true" /></Link>
            </Button>
          </div>

          {isLoading ? (
            <Card><CardContent className="p-6 text-sm text-muted-foreground">Loading response data…</CardContent></Card>
          ) : live.length === 0 ? (
            <Card className="border-slate-200 shadow-sm dark:border-slate-800">
              <CardContent className="flex flex-col items-center gap-2 p-8 text-center">
                <Ambulance className="size-8 text-muted-foreground" aria-hidden="true" />
                <p className="font-medium text-slate-800 dark:text-slate-200">
                  {liveFeedState === 'connected'
                    ? 'No active units reported'
                    : lastSuccessfulSync !== null
                      ? 'Last successful feed reported no units'
                      : 'No successful live-feed data available'}
                </p>
                <p className="max-w-lg text-sm text-muted-foreground">
                  {liveFeedState === 'connected'
                    ? 'The latest successful response contained no live ambulance units.'
                    : lastSuccessfulSync !== null && liveFeedState === 'checking'
                      ? 'The previous successful response was empty; a new feed check is in progress.'
                      : lastSuccessfulSync !== null
                        ? 'The previous successful response was empty; the current feed check failed.'
                        : 'Refresh to check the live-ambulance service again.'}
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-3 xl:grid-cols-2">
              {live.map((response, index) => {
                const emergencyFlag = getEmergencyFlag(response);
                const eta = getEta(response);
                const destination = response.hospitalName || (typeof response.destination === 'string' ? response.destination : undefined);
                const unit = response.driver?.ambulanceNumber;
                const driver = response.driver?.name;
                const key = response.tripId || response.driver?.id || `response-${index}`;

                return (
                  <article key={key} className={`rounded-xl border bg-card p-4 shadow-sm sm:p-5 ${emergencyFlag === true ? 'border-destructive/40' : 'border-slate-200 dark:border-slate-800'}`}>
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 items-start gap-3">
                        <div className={`flex size-11 shrink-0 items-center justify-center rounded-lg ${emergencyFlag === true ? 'bg-destructive/10 text-destructive' : 'bg-primary/10 text-primary'}`}>
                          <Ambulance className="size-5" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate font-semibold text-slate-950 dark:text-slate-50">{unit || 'Unit not reported'}</h3>
                          <p className="mt-1 truncate text-sm text-muted-foreground">{driver || 'Driver not reported'}</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 sm:justify-end">
                        {emergencyFlag === true ? (
                          <Badge variant="destructive">Emergency flag active</Badge>
                        ) : emergencyFlag === false ? (
                          <Badge variant="outline" className="border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300">No emergency flag</Badge>
                        ) : (
                          <Badge variant="outline">Emergency status not reported</Badge>
                        )}
                        {response.status && <Badge variant="secondary">{response.status}</Badge>}
                      </div>
                    </div>

                    <dl className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3 dark:border-slate-800">
                      <div className="min-w-0">
                        <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Destination</dt>
                        <dd className="mt-1 truncate text-sm font-medium text-slate-800 dark:text-slate-200">{destination || 'Not reported'}</dd>
                        {response.hospitalAddress && <dd className="mt-0.5 truncate text-xs text-muted-foreground">{response.hospitalAddress}</dd>}
                      </div>
                      <div>
                        <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{eta?.label || 'ETA'}</dt>
                        <dd className="mt-1 text-sm font-medium tabular-nums text-slate-800 dark:text-slate-200">{eta ? `${Math.round(eta.minutes)} min` : 'Not reported'}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Trip</dt>
                        <dd className="mt-1 truncate text-sm font-medium text-slate-800 dark:text-slate-200">{response.tripId || 'ID not reported'}</dd>
                      </div>
                    </dl>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <div className="grid gap-4 xl:grid-cols-2">
          <Card className="border-slate-200 shadow-sm dark:border-slate-800">
            <CardHeader className="border-b border-slate-100 pb-4 dark:border-slate-800">
              <CardTitle className="flex items-center gap-2 text-base">
                <BarChart3 className="size-4 text-primary" aria-hidden="true" /> System records
              </CardTitle>
            </CardHeader>
            <CardContent className="h-[300px] pt-5">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={systemRecords} margin={{ top: 8, right: 8, left: -16, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#94a3b8" opacity={0.25} />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 11 }} interval={0} angle={-12} textAnchor="end" height={48} />
                  <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }} />
                  <Tooltip cursor={{ fill: '#e2e8f0', opacity: 0.3 }} contentStyle={{ borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                  <Bar dataKey="total" fill="#172554" radius={[4, 4, 0, 0]} maxBarSize={42} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card className="border-slate-200 shadow-sm dark:border-slate-800">
            <CardHeader className="border-b border-slate-100 pb-4 dark:border-slate-800">
              <CardTitle className="flex items-center gap-2 text-base">
                <Ambulance className="size-4 text-primary" aria-hidden="true" /> Fleet status
              </CardTitle>
            </CardHeader>
            <CardContent className="grid min-h-[300px] gap-2 pt-5 sm:grid-cols-[minmax(0,1fr)_minmax(140px,0.8fr)] sm:items-center">
              {ambulances.length === 0 ? (
                <p className="col-span-full flex min-h-[250px] items-center justify-center text-center text-sm text-muted-foreground">No ambulance records returned.</p>
              ) : (
                <>
                  <div className="h-[250px] min-w-0" role="img" aria-label="Ambulance records grouped by the status returned from the API">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={fleetStatusData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={58} outerRadius={88} paddingAngle={2}>
                          {fleetStatusData.map((entry, index) => <Cell key={entry.name} fill={fleetColors[index % fleetColors.length]} />)}
                        </Pie>
                        <Tooltip contentStyle={{ borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <ul className="flex flex-col gap-2" aria-label="Fleet status counts">
                    {fleetStatusData.map((entry, index) => (
                      <li key={entry.name} className="flex items-center justify-between gap-3 text-sm">
                        <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
                          <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: fleetColors[index % fleetColors.length] }} aria-hidden="true" />
                          <span className="truncate">{entry.name}</span>
                        </span>
                        <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">{entry.value}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </CardContent>
          </Card>
        </div>

        <Card className="border-slate-200 shadow-sm dark:border-slate-800">
          <CardHeader className="border-b border-slate-100 pb-4 dark:border-slate-800">
            <CardTitle className="flex items-center gap-2 text-base">
              <ClipboardList className="size-4 text-primary" aria-hidden="true" /> Recent system records and audit activity
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {recentRecords.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">No audit or trip records returned.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentRecords.map(({ item, type, key }) => (
                  <li key={key} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300">{type}</span>
                      <span className="truncate text-sm font-medium text-slate-800 dark:text-slate-200">{item.action || item.module || item.hospitalName || (type === 'Trip' ? 'Trip record' : 'Audit record')}</span>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">{formatRecordTime(item)}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </main>
    </DashboardLayout>
  );
};

export default AdminDashboard;
