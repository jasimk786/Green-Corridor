import api from './api';

export interface Incident {
  _id?: string;
  incident_id: string;
  type: string;
  severity: 'CRITICAL' | 'HIGH' | 'WARNING' | 'INFO';
  source: string;
  ambulance_id?: string;
  junction_id?: string;
  signal_id?: string;
  trip_id?: string;
  timestamp: string;
  last_updated?: string;
  status: 'OPEN' | 'ACKNOWLEDGED' | 'INVESTIGATING' | 'RESOLVED' | 'FALSE_POSITIVE';
  description: string;
  duration_seconds: number;
  occurrence_count: number;
  details?: Record<string, any>;
  resolved_at?: string;
  resolved_by?: string;
  resolution_notes?: string;
}

export interface SystemHealthSummary {
  systemStatus: 'HEALTHY' | 'DEGRADED' | 'FAILED';
  activeEmergencies: number;
  components: {
    backend: string;
    database: string;
    websocket: string;
    trafficMasterTotal: number;
    trafficMasterHealthy: number;
    trafficSlaveTotal: number;
    trafficSlaveHealthy: number;
  };
  signals: {
    total: number;
    healthy: number;
    warning: number;
    failed: number;
    offline: number;
  };
  todayIncidents: {
    total: number;
    signalFailures: number;
    dataLossEvents: number;
    restorationFailures: number;
    controllerFailures: number;
  };
  activeIncidents: Incident[];
  ambulances: Array<{
    ambulance_id: string;
    overall_health: string;
    esp32: string;
    gps: string;
    emergency_button: string;
    lora: string;
    wifi: string;
    websocket: string;
    battery_level?: number;
    last_heartbeat?: string;
    last_gps_update?: string;
    last_location?: { latitude: number; longitude: number };
    current_trip_id?: string;
    destination?: { name: string; latitude?: number; longitude?: number };
    emergency_active: boolean;
  }>;
}

export const healthApi = {
  getSystemSummary: async (): Promise<SystemHealthSummary> => {
    const res = await api.get('/api/health/system-summary');
    return res.data?.data;
  },

  listIncidents: async (params?: {
    status?: string;
    severity?: string;
    ambulance_id?: string;
    junction_id?: string;
    limit?: number;
  }): Promise<Incident[]> => {
    const res = await api.get('/api/health/incidents', { params });
    return res.data?.incidents || [];
  },

  acknowledgeIncident: async (incidentId: string, acknowledgedBy = 'Operator'): Promise<void> => {
    await api.post(`/api/health/incidents/${incidentId}/acknowledge`, null, {
      params: { acknowledged_by: acknowledgedBy },
    });
  },

  resolveIncident: async (
    incidentId: string,
    payload: { resolved_by: string; resolution_notes: string; is_false_positive?: boolean }
  ): Promise<Incident> => {
    const res = await api.post(`/api/health/incidents/${incidentId}/resolve`, payload);
    return res.data?.incident;
  },

  getTripTimeline: async (tripId: string) => {
    const res = await api.get(`/api/health/trips/${tripId}/timeline`);
    return res.data?.events || [];
  },
};

