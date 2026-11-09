import { api } from '@/services/api';

export interface AiStatusResponse {
  configured: boolean;
  model: string;
  safety_mode: string;
  hardware_isolation: boolean;
}

export interface AiChatResponse {
  answer: string;
  source: 'GEMINI_AI' | 'SYSTEM_TELEMETRY';
  suggested_questions: string[];
  verified_at: string;
  active_emergencies: number;
  disclaimer: string;
}

export interface AiTrafficAnalysisResponse {
  analysis: string;
  route_label: string;
  congestion_level: string;
  distance_km: number;
  duration_min: number;
  analyzed_at: string;
}

export interface AiReportResponse {
  title: string;
  report_type: string;
  generated_at: string;
  period_start: string;
  period_end: string;
  metrics: {
    completed_trips: number;
    active_trips: number;
    junctions_monitored: number;
    incidents_flagged: number;
  };
  content: string;
}

export const aiService = {
  async getStatus(): Promise<AiStatusResponse> {
    const res = await api.get<AiStatusResponse>('/ai/status');
    return res.data;
  },

  async askAi(query: string, role: string = 'tmc'): Promise<AiChatResponse> {
    const res = await api.post<AiChatResponse>('/ai/chat', { query, role });
    return res.data;
  },

  async analyzeCorridor(params: {
    routeLabel: string;
    distanceKm: number;
    durationMin: number;
    congestionLevel?: string;
    trafficHotspots?: any[];
    alternativeRoutes?: any[];
  }): Promise<AiTrafficAnalysisResponse> {
    const res = await api.post<AiTrafficAnalysisResponse>('/ai/traffic-summary', {
      routeLabel: params.routeLabel,
      distanceKm: params.distanceKm,
      durationMin: params.durationMin,
      congestionLevel: params.congestionLevel || 'MODERATE',
      trafficHotspots: params.trafficHotspots || [],
      alternativeRoutes: params.alternativeRoutes || [],
    });
    return res.data;
  },

  async generateReport(type: 'daily' | 'weekly' | 'monthly' = 'daily'): Promise<AiReportResponse> {
    const res = await api.get<AiReportResponse>(`/ai/reports/${type}`);
    return res.data;
  },

  async explainIncident(incident: any): Promise<{ explanation: string; severity: string }> {
    const res = await api.post('/ai/explain-incident', { incident });
    return res.data;
  },
};

