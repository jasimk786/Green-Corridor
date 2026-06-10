import axios, { AxiosInstance, AxiosError } from 'axios';
import { 
  LoginCredentials, 
  DriverSignupData, 
  AuthResponse, 
  Driver, 
  Hospital, 
  Route, 
  Trip,
  Location,
  ApiResponse 
} from '@/types';

// Create axios instance with base configuration
const configuredBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').trim();
const API_BASE_URL = configuredBaseUrl || '/api';

const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor to add auth token
api.interceptors.request.use(
  (config) => {
    // Helps avoid ngrok browser interstitial page for API calls.
    config.headers['ngrok-skip-browser-warning'] = 'true';

    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor for error handling
api.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    // Only logout on 401 from auth-protected endpoints, not from general API errors
    if (error.response?.status === 401) {
      const url = error.config?.url || '';
      // Don't logout for map/route endpoints or if already on login page
      if (!url.includes('/map/') && !url.includes('/auth/')) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

// Auth API
export const authApi = {
  login: async (credentials: LoginCredentials): Promise<AuthResponse> => {
    const response = await api.post<AuthResponse>('/auth/login', credentials);
    return response.data;
  },

  signupDriver: async (data: DriverSignupData): Promise<ApiResponse<null>> => {
    const response = await api.post<ApiResponse<null>>('/auth/signup-driver', data);
    return response.data;
  },

  logout: () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
  },
};

// Admin API
export const adminApi = {
  getPendingDrivers: async (): Promise<Driver[]> => {
    const response = await api.get<Driver[]>('/admin/pending-drivers');
    return response.data;
  },

  getApprovedDrivers: async (): Promise<Driver[]> => {
    const response = await api.get<Driver[]>('/admin/approved-drivers');
    return response.data;
  },

  approveDriver: async (driverId: string): Promise<ApiResponse<null>> => {
    const response = await api.post<ApiResponse<null>>('/admin/approve-driver', { driverId });
    return response.data;
  },

  rejectDriver: async (driverId: string): Promise<ApiResponse<null>> => {
    const response = await api.post<ApiResponse<null>>('/admin/reject-driver', { driverId });
    return response.data;
  },

  disableDriver: async (driverId: string): Promise<ApiResponse<null>> => {
    const response = await api.post<ApiResponse<null>>('/admin/disable-driver', { driverId });
    return response.data;
  },

  getTripLogs: async (): Promise<Trip[]> => {
    const response = await api.get<Trip[]>('/admin/trip-logs');
    return response.data;
  },

  getLiveAmbulances: async (): Promise<Array<{
    tripId?: string;
    hospitalName?: string;
    hospitalAddress?: string;
    destination?: {
      latitude?: number;
      longitude?: number;
    };
    route?: {
      distanceKm?: number;
      etaMin?: number;
      note?: string;
      plannedEtaMin?: number;
      currentEtaMin?: number;
      etaDriftMin?: number;
      etaDriftStatus?: 'on-time' | 'warning' | 'critical';
      signalDensityPerKm?: number;
      switchCount?: number;
      lastSwitchReason?: string;
      lastSwitchFrom?: string;
      lastSwitchTo?: string;
      lastSwitchedAt?: string;
      switchEvents?: Array<{
        switchedAt?: string;
        reason?: string;
        fromRouteLabel?: string;
        toRouteLabel?: string;
        fromEtaMin?: number;
        toEtaMin?: number;
        trafficLevel?: string;
        redSignals?: number;
      }>;
      predictedEtaMin?: number;
      predictionConfidence?: number;
      predictionModel?: string;
      predictionInputs?: {
        historicalSpeedKmh?: number;
        liveSpeedKmh?: number;
        blendedSpeedKmh?: number;
        timeOfDayFactor?: number;
        historySampleCount?: number;
      };
    };
    health?: {
      gpsAgeSec?: number;
      gpsAccuracyM?: number;
      batteryLevel?: number;
      signalType?: string;
      signalScore?: number;
      isGpsStale?: boolean;
    };
    startedAt?: string;
    status?: string;
    lastUpdate?: number;
    driver: Partial<Driver> | null;
    location: Partial<Location> | null;
    emergency_active?: boolean;
    emergency_last_alert_at?: string;
    emergency_last_reason?: string;
    emergency_last_device_id?: string;
  }>> => {
    const response = await api.get<Array<{
      tripId?: string;
      hospitalName?: string;
      hospitalAddress?: string;
      destination?: {
        latitude?: number;
        longitude?: number;
      };
      route?: {
        distanceKm?: number;
        etaMin?: number;
        note?: string;
        plannedEtaMin?: number;
        currentEtaMin?: number;
        etaDriftMin?: number;
        etaDriftStatus?: 'on-time' | 'warning' | 'critical';
        signalDensityPerKm?: number;
        switchCount?: number;
        lastSwitchReason?: string;
        lastSwitchFrom?: string;
        lastSwitchTo?: string;
        lastSwitchedAt?: string;
        switchEvents?: Array<{
          switchedAt?: string;
          reason?: string;
          fromRouteLabel?: string;
          toRouteLabel?: string;
          fromEtaMin?: number;
          toEtaMin?: number;
          trafficLevel?: string;
          redSignals?: number;
        }>;
        predictedEtaMin?: number;
        predictionConfidence?: number;
        predictionModel?: string;
        predictionInputs?: {
          historicalSpeedKmh?: number;
          liveSpeedKmh?: number;
          blendedSpeedKmh?: number;
          timeOfDayFactor?: number;
          historySampleCount?: number;
        };
      };
      health?: {
        gpsAgeSec?: number;
        gpsAccuracyM?: number;
        batteryLevel?: number;
        signalType?: string;
        signalScore?: number;
        isGpsStale?: boolean;
      };
      startedAt?: string;
      status?: string;
      lastUpdate?: number;
      driver: Partial<Driver> | null;
      location: Partial<Location> | null;
      emergency_active?: boolean;
      emergency_last_alert_at?: string;
      emergency_last_reason?: string;
      emergency_last_device_id?: string;
    }>>('/admin/live-ambulances');
    return response.data;
  },
};

// Map API
export const mapApi = {
  getNearbyHospitals: async (latitude: number, longitude: number): Promise<Hospital[]> => {
    const response = await api.get<Hospital[]>('/map/nearby-hospitals', {
      params: { latitude, longitude },
    });
    return response.data;
  },

  getRoute: async (
    originLat: number,
    originLng: number,
    destLat: number,
    destLng: number
  ): Promise<Route> => {
    const response = await api.get<Route>('/map/route', {
      params: {
        originLat,
        originLng,
        destLat,
        destLng,
      },
    });
    return response.data;
  },
};

// Trip API
export const tripApi = {
  startTrip: async (
    hospitalId: string,
    location: Location,
    details?: {
      hospitalName?: string;
      hospitalAddress?: string;
      destinationLatitude?: number;
      destinationLongitude?: number;
      routeDistanceKm?: number;
      routeEtaMin?: number;
      routeNote?: string;
      signalCount?: number;
      signalDensityPerKm?: number;
      routeSwitchCount?: number;
      routeLastSwitchReason?: string;
      routeLastSwitchFrom?: string;
      routeLastSwitchTo?: string;
      routeLastSwitchedAt?: string;
    }
  ): Promise<Trip> => {
    let driverContext: { id?: string; name?: string; ambulanceNumber?: string } = {};
    try {
      const rawUser = localStorage.getItem('user');
      if (rawUser) {
        const parsedUser = JSON.parse(rawUser) as { id?: string; name?: string; ambulanceNumber?: string };
        driverContext = {
          id: parsedUser.id,
          name: parsedUser.name,
          ambulanceNumber: parsedUser.ambulanceNumber,
        };
      }
    } catch (_error) {
      // Ignore malformed localStorage user payload.
    }

    const response = await api.post<Trip>('/trip/start', {
      hospitalId,
      latitude: location.latitude,
      longitude: location.longitude,
      driverId: driverContext.id,
      driverName: driverContext.name,
      ambulanceNumber: driverContext.ambulanceNumber,
      hospitalName: details?.hospitalName,
      hospitalAddress: details?.hospitalAddress,
      destinationLatitude: details?.destinationLatitude,
      destinationLongitude: details?.destinationLongitude,
      routeDistanceKm: details?.routeDistanceKm,
      routeEtaMin: details?.routeEtaMin,
      routeNote: details?.routeNote,
      signalCount: details?.signalCount,
      signalDensityPerKm: details?.signalDensityPerKm,
      routeSwitchCount: details?.routeSwitchCount,
      routeLastSwitchReason: details?.routeLastSwitchReason,
      routeLastSwitchFrom: details?.routeLastSwitchFrom,
      routeLastSwitchTo: details?.routeLastSwitchTo,
      routeLastSwitchedAt: details?.routeLastSwitchedAt,
    });
    return response.data;
  },

  reportRouteSwitch: async (
    tripId: string,
    payload: {
      reason: string;
      fromRouteLabel?: string;
      toRouteLabel?: string;
      fromEtaMin?: number;
      toEtaMin?: number;
      trafficLevel?: string;
      redSignals?: number;
    }
  ): Promise<{ status: string; switchCount?: number; lastSwitchedAt?: string }> => {
    const response = await api.post<{ status: string; switchCount?: number; lastSwitchedAt?: string }>('/trip/route-switch', {
      tripId,
      ...payload,
    });
    return response.data;
  },

  triggerManualAlert: async (
    tripId: string,
    payload?: {
      reason?: string;
      latitude?: number;
      longitude?: number;
    }
  ): Promise<{ status: string; tripId: string; reason?: string }> => {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await api.post<{ status: string; tripId: string; reason?: string }>(
          '/trip/manual-alert',
          {
            tripId,
            reason: payload?.reason,
            latitude: payload?.latitude,
            longitude: payload?.longitude,
          },
          { timeout: 8000 }
        );
        return response.data;
      } catch (error) {
        lastError = error;
        const axiosError = error as AxiosError;
        const status = axiosError.response?.status;
        const canRetry = status === undefined || status >= 500 || status === 429;

        if (!canRetry || attempt === 2) {
          throw error;
        }

        await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
      }
    }

    throw lastError;
  },

  clearManualAlert: async (
    tripId: string,
    payload?: {
      reason?: string;
    }
  ): Promise<{ status: string; tripId: string; reason?: string }> => {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await api.post<{ status: string; tripId: string; reason?: string }>(
          '/trip/manual-alert-clear',
          {
            tripId,
            reason: payload?.reason,
          },
          { timeout: 8000 }
        );
        return response.data;
      } catch (error) {
        lastError = error;
        const axiosError = error as AxiosError;
        const status = axiosError.response?.status;
        const canRetry = status === undefined || status >= 500 || status === 429;

        if (!canRetry || attempt === 2) {
          throw error;
        }

        await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
      }
    }

    throw lastError;
  },

  triggerHardwareButton: async (
    tripId: string,
    payload: {
      deviceId: string;
      reason?: string;
      latitude?: number;
      longitude?: number;
      pressedAt?: number;
      deviceToken?: string;
    }
  ): Promise<{ status: string; tripId: string; reason?: string }> => {
    const response = await api.post<{ status: string; tripId: string; reason?: string }>(
      '/trip/hardware-button',
      {
        tripId,
        deviceId: payload.deviceId,
        reason: payload.reason,
        latitude: payload.latitude,
        longitude: payload.longitude,
        pressedAt: payload.pressedAt,
      },
      {
        headers: payload.deviceToken
          ? {
              'x-device-token': payload.deviceToken,
            }
          : undefined,
      }
    );
    return response.data;
  },

  updateLocation: async (
    tripId: string,
    location: Location
  ): Promise<{ status: string; autoEnded?: boolean; message?: string; distanceToDestinationKm?: number }> => {
    const response = await api.post<{ status: string; autoEnded?: boolean; message?: string; distanceToDestinationKm?: number }>('/trip/location-update', {
      tripId,
      latitude: location.latitude,
      longitude: location.longitude,
      timestamp: location.timestamp,
      gpsAccuracyM: location.gpsAccuracyM,
      batteryLevel: location.batteryLevel,
      signalType: location.signalType,
    });
    return response.data;
  },

  endTrip: async (tripId: string): Promise<ApiResponse<null>> => {
    const response = await api.post<ApiResponse<null>>('/trip/end', { tripId });
    return response.data;
  },
};

export default api;
