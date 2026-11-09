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

export const junctionApi = {
  list: async (active?: boolean): Promise<Junction[]> => {
    const params = active !== undefined ? { active } : undefined;
    const response = await api.get<Junction[]>('/junctions', { params });
    return response.data;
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
};
