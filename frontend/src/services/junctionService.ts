import api from '@/services/api';

export interface ApproachInput {
  signal_id: string;
  latitude: number;
  longitude: number;
}

export interface JunctionInput {
  junction_id: string;
  name: string;
  area: string;
  activation_radius_m: number;
  active?: boolean;
  approaches: Record<string, ApproachInput>; // keys: north, east, south, west
}

export interface Junction extends JunctionInput {
  id: string; // internal DB id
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
};
