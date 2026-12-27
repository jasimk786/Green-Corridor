import api from '@/services/api';

export interface DirectionalLightState {
  red: boolean;
  yellow: boolean;
  green: boolean;
  blue: boolean;
  last_change?: string;
}

export interface DeviceHealth {
  rssi?: number;
  vcc?: number;
  uptime_sec?: number;
  fault?: string | null;
  verification_mode?: string;
}

export interface ApproachInput {
  signal_id: string;
  latitude: number;
  longitude: number;
}

export interface JunctionInput {
  junction_id: string;
  name: string;
  area: string;
  latitude?: number;
  longitude?: number;
  hardware_device_id?: string;
  activation_radius_m: number;
  active?: boolean;
  approaches: Record<string, ApproachInput>; // keys: north, east, south, west
}

export interface Junction extends JunctionInput {
  _id?: string;
  id: string; // internal DB id
  status?: 'ONLINE' | 'OFFLINE' | 'STALE' | 'EMERGENCY' | 'FAULT' | 'DISABLED';
  operating_mode?: 'NORMAL_CYCLE' | 'EMERGENCY_PREEMPTION' | 'ALL_RED_CLEARANCE' | 'MANUAL_OVERRIDE' | 'FAIL_SAFE_FLASH';
  last_heartbeat?: string | null;
  last_sequence_num?: number;
  reported_states?: Record<string, DirectionalLightState>;
  device_health?: DeviceHealth;
  updatedAt?: string;
}

export interface HardwareTelemetryPayload {
  junction_id: string;
  hardware_device_id: string;
  sequence_num: number;
  timestamp_ms?: number;
  operating_mode: string;
  reported_states: Record<string, { red: boolean; yellow: boolean; green: boolean; blue: boolean }>;
  device_health?: DeviceHealth;
  raw_packet?: string;
}

export const DEFAULT_FALLBACK_JUNCTIONS: Junction[] = [
  {
    id: "seed-001",
    junction_id: "001",
    name: "Mission Hospital Junction",
    area: "Mandi Mohalla, Mysuru",
    latitude: 12.285688,
    longitude: 76.642958,
    hardware_device_id: "ESP32-MASTER-001",
    activation_radius_m: 500,
    active: true,
    status: "ONLINE",
    operating_mode: "NORMAL_CYCLE",
    approaches: {
      north: { signal_id: "SIG-N-001", latitude: 12.286688, longitude: 76.642958 },
      east: { signal_id: "SIG-E-001", latitude: 12.285688, longitude: 76.643958 },
      south: { signal_id: "SIG-S-001", latitude: 12.284688, longitude: 76.642958 },
      west: { signal_id: "SIG-W-001", latitude: 12.285688, longitude: 76.641958 },
    },
    reported_states: {
      north: { red: true, yellow: false, green: false, blue: false },
      east: { red: true, yellow: false, green: false, blue: false },
      south: { red: true, yellow: false, green: false, blue: false },
      west: { red: true, yellow: false, green: false, blue: false },
    },
  },
  {
    id: "seed-002",
    junction_id: "002",
    name: "Kadkola Industrial Junction",
    area: "Kadkola Industrial Area, Mysuru",
    latitude: 12.193815,
    longitude: 76.666406,
    hardware_device_id: "ESP32-MASTER-002",
    activation_radius_m: 500,
    active: true,
    status: "ONLINE",
    operating_mode: "NORMAL_CYCLE",
    approaches: {
      north: { signal_id: "SIG-N-002", latitude: 12.194815, longitude: 76.666406 },
      east: { signal_id: "SIG-E-002", latitude: 12.193815, longitude: 76.667406 },
      south: { signal_id: "SIG-S-002", latitude: 12.192815, longitude: 76.666406 },
      west: { signal_id: "SIG-W-002", latitude: 12.193815, longitude: 76.665406 },
    },
    reported_states: {
      north: { red: true, yellow: false, green: false, blue: false },
      east: { red: true, yellow: false, green: false, blue: false },
      south: { red: true, yellow: false, green: false, blue: false },
      west: { red: true, yellow: false, green: false, blue: false },
    },
  },
  {
    id: "seed-003",
    junction_id: "003",
    name: "Ramaswamy Circle",
    area: "Central Mysuru",
    latitude: 12.2958,
    longitude: 76.6394,
    hardware_device_id: "ESP32-MASTER-003",
    activation_radius_m: 500,
    active: true,
    status: "ONLINE",
    operating_mode: "NORMAL_CYCLE",
    approaches: {
      north: { signal_id: "SIG-N-003", latitude: 12.2968, longitude: 76.6394 },
      east: { signal_id: "SIG-E-003", latitude: 12.2958, longitude: 76.6404 },
      south: { signal_id: "SIG-S-003", latitude: 12.2948, longitude: 76.6394 },
      west: { signal_id: "SIG-W-003", latitude: 12.2958, longitude: 76.6384 },
    },
    reported_states: {
      north: { red: true, yellow: false, green: false, blue: false },
      east: { red: true, yellow: false, green: false, blue: false },
      south: { red: true, yellow: false, green: false, blue: false },
      west: { red: true, yellow: false, green: false, blue: false },
    },
  },
];

export const junctionApi = {
  list: async (active?: boolean): Promise<Junction[]> => {
    try {
      const params = active !== undefined ? { active } : undefined;
      const response = await api.get<Junction[]>('/junctions', { params });
      if (Array.isArray(response.data) && response.data.length > 0) {
        return response.data;
      }
      return DEFAULT_FALLBACK_JUNCTIONS;
    } catch (err) {
      console.warn('Backend /junctions unavailable, using default traffic signals:', err);
      return DEFAULT_FALLBACK_JUNCTIONS;
    }
  },
  get: async (junctionId: string): Promise<Junction> => {
    const response = await api.get<Junction>(`/junctions/${junctionId}`);
    return response.data;
  },
  create: async (payload: JunctionInput): Promise<Junction> => {
    const response = await api.post<Junction>('/junctions', payload);
    return response.data;
  },
  update: async (junctionId: string, payload: JunctionInput): Promise<Junction> => {
    const response = await api.put<Junction>(`/junctions/${junctionId}`, payload);
    return response.data;
  },
  delete: async (junctionId: string): Promise<{ status: string; junction_id: string }> => {
    const response = await api.delete<{ status: string; junction_id: string }>(`/junctions/${junctionId}`);
    return response.data;
  },
  toggleStatus: async (junctionId: string): Promise<Junction> => {
    const response = await api.patch<Junction>(`/junctions/${junctionId}/toggle`);
    return response.data;
  },
  dispatchCommand: async (junctionId: string, cmd: { command: string; approach?: string; duration_sec?: number; reason?: string }): Promise<any> => {
    const response = await api.post(`/junctions/${junctionId}/command`, cmd);
    return response.data;
  },
  postTelemetry: async (payload: HardwareTelemetryPayload): Promise<any> => {
    const response = await api.post('/junctions/telemetry', payload);
    return response.data;
  },
  getActivationHistory: async (junctionId?: string, limit = 100): Promise<Array<{
    id: string;
    source: string;
    junction_id: string;
    state: string;
    command: string;
    approach?: string;
    trip_id?: string | null;
    ambulance_id?: string | null;
    hardware_ack?: boolean | null;
    reason?: string | null;
    timestamp: string;
  }>> => {
    const response = await api.get('/junctions/history/activations', {
      params: { ...(junctionId ? { junction_id: junctionId } : {}), limit },
    });
    return Array.isArray(response.data?.history) ? response.data.history : [];
  },
  getFifoQueues: async (): Promise<Array<{
    junction_id: string;
    state: string;
    controlling_trip_id?: string | null;
    controlling_ambulance_id?: string | null;
    approach_direction?: string | null;
    queue_length: number;
    queue: Array<{
      queue_position: number;
      trip_id: string;
      ambulance_id?: string;
      approach_direction?: string;
      destination?: string;
      status: string;
    }>;
  }>> => {
    const response = await api.get('/junctions/coordination/queues');
    return Array.isArray(response.data?.junctions) ? response.data.junctions : [];
  },
};
