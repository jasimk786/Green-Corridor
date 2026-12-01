import React, { useState, useEffect, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AlertTriangle, Ambulance, MapPin, Clock, Bell, BellOff, CheckCircle, Activity, Navigation, Hospital } from 'lucide-react';
import { useMedicalOfficer } from '@/contexts/MedicalOfficerContext';

// --- Alert Types ---
type AlertType =
  | 'Critical Emergency'
  | 'Patient Pickup'
  | 'Normal Transport'
  | 'Trip Started'
  | 'Emergency Activated'
  | 'Ambulance Reached Hospital'
  | 'Patient Dropped'
  | 'Trip Completed'
  | 'Normal Transport Started';

interface AlertItem {
  id: string;
  type: AlertType;
  ambulanceId: string;
  driverName: string;
  location: string;
  destinationHospital: string;
  time: string;
  tripId: string;
  read: boolean;
}

// --- Demo Seed Data ---
const DEMO_ALERTS: AlertItem[] = [
  { id: 'ALT-001', type: 'Critical Emergency', ambulanceId: 'AMB-101', driverName: 'Rajesh Kumar', location: '12.9352, 77.6245 — MG Road', destinationHospital: 'City General Hospital', time: new Date(Date.now() - 60000).toISOString(), tripId: 'TRP-9921', read: false },
  { id: 'ALT-002', type: 'Emergency Activated', ambulanceId: 'AMB-101', driverName: 'Rajesh Kumar', location: '12.9401, 77.6190 — Brigade Rd', destinationHospital: 'City General Hospital', time: new Date(Date.now() - 120000).toISOString(), tripId: 'TRP-9921', read: false },
  { id: 'ALT-003', type: 'Trip Started', ambulanceId: 'AMB-102', driverName: 'Arun Sharma', location: '12.9550, 77.6000 — Rajajinagar', destinationHospital: 'Apollo Hospital', time: new Date(Date.now() - 180000).toISOString(), tripId: 'TRP-9922', read: false },
  { id: 'ALT-004', type: 'Patient Pickup', ambulanceId: 'AMB-102', driverName: 'Arun Sharma', location: '12.9550, 77.6000 — Sector 4 Junction', destinationHospital: 'Apollo Hospital', time: new Date(Date.now() - 300000).toISOString(), tripId: 'TRP-9922', read: true },
  { id: 'ALT-005', type: 'Normal Transport Started', ambulanceId: 'AMB-105', driverName: 'Suresh Menon', location: '12.9680, 77.5800 — Yeshwanthpur', destinationHospital: 'City General Hospital', time: new Date(Date.now() - 420000).toISOString(), tripId: 'TRP-9923', read: true },
  { id: 'ALT-006', type: 'Ambulance Reached Hospital', ambulanceId: 'AMB-103', driverName: 'Vikram Patel', location: '12.9716, 77.5946 — City General', destinationHospital: 'City General Hospital', time: new Date(Date.now() - 600000).toISOString(), tripId: 'TRP-9918', read: true },
  { id: 'ALT-007', type: 'Patient Dropped', ambulanceId: 'AMB-103', driverName: 'Vikram Patel', location: '12.9716, 77.5946 — City General ED', destinationHospital: 'City General Hospital', time: new Date(Date.now() - 660000).toISOString(), tripId: 'TRP-9918', read: true },
  { id: 'ALT-008', type: 'Trip Completed', ambulanceId: 'AMB-103', driverName: 'Vikram Patel', location: '12.9716, 77.5946 — City General', destinationHospital: 'City General Hospital', time: new Date(Date.now() - 720000).toISOString(), tripId: 'TRP-9918', read: true },
  { id: 'ALT-009', type: 'Normal Transport', ambulanceId: 'AMB-106', driverName: 'Ravi Nair', location: '12.9300, 77.6100 — Koramangala', destinationHospital: 'Fortis Hospital', time: new Date(Date.now() - 900000).toISOString(), tripId: 'TRP-9917', read: true },
  { id: 'ALT-010', type: 'Critical Emergency', ambulanceId: 'AMB-108', driverName: 'Karthik Rao', location: '12.9800, 77.5700 — Malleshwaram', destinationHospital: 'St. John\'s Hospital', time: new Date(Date.now() - 1200000).toISOString(), tripId: 'TRP-9916', read: true },
];

// --- New alert generator (simulates live SSE) ---
const RANDOM_TYPES: AlertType[] = ['Trip Started', 'Patient Pickup', 'Normal Transport', 'Emergency Activated', 'Critical Emergency', 'Ambulance Reached Hospital', 'Trip Completed'];
const RANDOM_DRIVERS = ['Rajesh Kumar', 'Arun Sharma', 'Suresh Menon', 'Vikram Patel', 'Ravi Nair', 'Karthik Rao'];
const RANDOM_AMBS = ['AMB-101', 'AMB-102', 'AMB-103', 'AMB-105', 'AMB-106', 'AMB-108'];
const RANDOM_HOSPITALS = ['City General Hospital', 'Apollo Hospital', 'Fortis Hospital', 'St. John\'s Hospital'];
const RANDOM_LOCATIONS = ['MG Road', 'Koramangala', 'Indiranagar', 'Whitefield', 'Rajajinagar', 'Malleshwaram'];

const generateRandomAlert = (): AlertItem => {
  const type = RANDOM_TYPES[Math.floor(Math.random() * RANDOM_TYPES.length)];
  const idx = Math.floor(Math.random() * RANDOM_DRIVERS.length);
  return {
    id: 'ALT-' + Date.now(),
    type,
    ambulanceId: RANDOM_AMBS[idx],
    driverName: RANDOM_DRIVERS[idx],
    location: `12.${(9300 + Math.floor(Math.random() * 600)).toString()}, 77.${(5700 + Math.floor(Math.random() * 500)).toString()} — ${RANDOM_LOCATIONS[Math.floor(Math.random() * RANDOM_LOCATIONS.length)]}`,
    destinationHospital: RANDOM_HOSPITALS[Math.floor(Math.random() * RANDOM_HOSPITALS.length)],
    time: new Date().toISOString(),
    tripId: 'TRP-' + (9900 + Math.floor(Math.random() * 100)),
    read: false,
  };
};

// --- Style Helpers ---
const getAlertStyle = (type: AlertType) => {
  switch (type) {
    case 'Critical Emergency':
      return { bg: 'bg-red-50 border-red-300', icon: <AlertTriangle className="h-5 w-5 text-red-600" />, badge: <Badge className="bg-red-500 hover:bg-red-600 animate-pulse">CRITICAL</Badge> };
    case 'Emergency Activated':
      return { bg: 'bg-red-50/60 border-red-200', icon: <AlertTriangle className="h-5 w-5 text-red-500" />, badge: <Badge className="bg-red-400 hover:bg-red-500">Emergency</Badge> };
    case 'Patient Pickup':
      return { bg: 'bg-yellow-50 border-yellow-200', icon: <MapPin className="h-5 w-5 text-yellow-600" />, badge: <Badge className="bg-yellow-500 hover:bg-yellow-600 text-black">Pickup</Badge> };
    case 'Normal Transport':
    case 'Normal Transport Started':
      return { bg: 'bg-green-50 border-green-200', icon: <Navigation className="h-5 w-5 text-green-600" />, badge: <Badge className="bg-green-500 hover:bg-green-600">Transport</Badge> };
    case 'Trip Started':
      return { bg: 'bg-blue-50 border-blue-200', icon: <Activity className="h-5 w-5 text-blue-600" />, badge: <Badge className="bg-blue-500 hover:bg-blue-600">Started</Badge> };
    case 'Ambulance Reached Hospital':
      return { bg: 'bg-indigo-50 border-indigo-200', icon: <Hospital className="h-5 w-5 text-indigo-600" />, badge: <Badge className="bg-indigo-500 hover:bg-indigo-600">Reached</Badge> };
    case 'Patient Dropped':
      return { bg: 'bg-purple-50 border-purple-200', icon: <CheckCircle className="h-5 w-5 text-purple-600" />, badge: <Badge className="bg-purple-500 hover:bg-purple-600">Dropped</Badge> };
    case 'Trip Completed':
      return { bg: 'bg-emerald-50 border-emerald-200', icon: <CheckCircle className="h-5 w-5 text-emerald-600" />, badge: <Badge className="bg-emerald-500 hover:bg-emerald-600">Completed</Badge> };
    default:
      return { bg: 'bg-gray-50 border-gray-200', icon: <Bell className="h-5 w-5 text-gray-500" />, badge: <Badge variant="secondary">{type}</Badge> };
  }
};

const formatTime = (iso: string) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return d.toLocaleDateString();
};

// --- Main Component ---
export const Alerts = () => {
  const { auditLogs } = useMedicalOfficer();
  const [filter, setFilter] = useState<'all' | 'critical' | 'unread'>('all');
  const [liveFeed, setLiveFeed] = useState(true);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());

  const mappedAlerts = useMemo<AlertItem[]>(() => {
    return (Array.isArray(auditLogs) ? auditLogs : []).map((log, idx) => {
      let type: AlertType = 'Normal Transport';
      const action = String(log?.action || '').toLowerCase();
      if (action.includes('critical') || action.includes('emergency')) type = 'Critical Emergency';
      else if (action.includes('started')) type = 'Trip Started';
      else if (action.includes('completed')) type = 'Trip Completed';
      else if (action.includes('hospital')) type = 'Ambulance Reached Hospital';
      else if (action.includes('pickup')) type = 'Patient Pickup';
      else if (action.includes('dropped')) type = 'Patient Dropped';

      const id = String(log?.id || `alert-${idx}`);
      return {
        id,
        type,
        ambulanceId: String(log?.entityId || 'Unknown'),
        driverName: String(log?.officerName || 'System'),
        location: String(log?.module || 'System'),
        destinationHospital: typeof log?.reason === 'string' ? log.reason : String(log?.action || ''),
        time: String(log?.timestamp || ''),
        tripId: String(log?.entityId || ''),
        read: readIds.has(id),
      };
    });
  }, [auditLogs, readIds]);

  const markAllRead = () => {
    setReadIds(new Set(mappedAlerts.map(a => a.id)));
  };
  const markRead = (id: string) => {
    setReadIds(prev => new Set(prev).add(id));
  };

  const filtered = mappedAlerts.filter(a => {
    if (filter === 'critical') return a.type === 'Critical Emergency' || a.type === 'Emergency Activated';
    if (filter === 'unread') return !a.read;
    return true;
  });

  const unreadCount = mappedAlerts.filter(a => !a.read).length;


  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Alert Center</h1>
          <p className="text-muted-foreground mt-1">Real-time emergency and trip alerts (DEMO DATA)</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant="outline" className={`cursor-pointer ${liveFeed ? 'border-green-500 text-green-700' : 'border-gray-300'}`} onClick={() => setLiveFeed(!liveFeed)}>
            {liveFeed ? <Bell className="w-3 h-3 mr-1" /> : <BellOff className="w-3 h-3 mr-1" />}
            {liveFeed ? 'Live Feed ON' : 'Live Feed OFF'}
          </Badge>
          {unreadCount > 0 && (
            <Badge className="bg-red-500 hover:bg-red-600">{unreadCount} unread</Badge>
          )}
          <Button variant="outline" size="sm" onClick={markAllRead}>Mark All Read</Button>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex gap-2">
        <Button variant={filter === 'all' ? 'default' : 'outline'} size="sm" onClick={() => setFilter('all')}>All ({mappedAlerts.length})</Button>
        <Button variant={filter === 'critical' ? 'destructive' : 'outline'} size="sm" onClick={() => setFilter('critical')}>
          <AlertTriangle className="w-3 h-3 mr-1" /> Critical ({mappedAlerts.filter(a => a.type === 'Critical Emergency' || a.type === 'Emergency Activated').length})
        </Button>
        <Button variant={filter === 'unread' ? 'default' : 'outline'} size="sm" onClick={() => setFilter('unread')}>Unread ({unreadCount})</Button>
      </div>

      {/* Alert Cards */}
      <div className="space-y-3">
        {filtered.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-muted-foreground">
              No alerts matching the current filter.
            </CardContent>
          </Card>
        ) : (
          filtered.map(alert => {
            const style = getAlertStyle(alert.type);
            const isCritical = alert.type === 'Critical Emergency';

            return (
              <Card
                key={alert.id}
                className={`border-l-4 transition-all ${style.bg} ${!alert.read ? 'shadow-md' : 'opacity-80'} ${isCritical ? 'ring-2 ring-red-400 ring-offset-2' : ''}`}
                onClick={() => markRead(alert.id)}
              >
                <CardContent className="py-4 px-5">
                  <div className="flex items-start gap-4">
                    {/* Icon */}
                    <div className={`mt-1 shrink-0 flex items-center justify-center h-10 w-10 rounded-full ${isCritical ? 'bg-red-100 animate-pulse' : 'bg-white/70'}`}>
                      {style.icon}
                    </div>

                    {/* Body */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        {style.badge}
                        {!alert.read && <span className="h-2 w-2 rounded-full bg-blue-500 shrink-0"></span>}
                        <span className="text-xs text-muted-foreground ml-auto whitespace-nowrap">
                          <Clock className="w-3 h-3 inline mr-1" />{formatTime(alert.time)}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-1 mt-2 text-sm">
                        <div>
                          <span className="text-muted-foreground">Ambulance: </span>
                          <span className="font-medium">{alert.ambulanceId}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Driver: </span>
                          <span className="font-medium">{alert.driverName}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Trip: </span>
                          <span className="font-medium">{alert.tripId}</span>
                        </div>
                        <div className="sm:col-span-2 lg:col-span-1">
                          <span className="text-muted-foreground">Location: </span>
                          <span className="font-medium">{alert.location}</span>
                        </div>
                        <div className="sm:col-span-2 lg:col-span-2">
                          <span className="text-muted-foreground">Destination: </span>
                          <span className="font-medium">{alert.destinationHospital}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
};
