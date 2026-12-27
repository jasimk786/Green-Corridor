/* eslint-disable @typescript-eslint/no-explicit-any */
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
  ApiResponse,
  IssuedCredentials,
  HospitalRegistration,
  TmcUser,
  User,
  ProblemStatement,
  ProblemStatementInput,
  OnboardingState,
  TrafficStatus,
  TrafficIncident,
  TrafficIncidentsResponse,
  DynamicHospital,
} from '@/types';

let configuredBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').trim();
if (configuredBaseUrl && !configuredBaseUrl.endsWith('/api') && !configuredBaseUrl.endsWith('/api/')) {
  configuredBaseUrl = `${configuredBaseUrl.replace(/\/+$/, '')}/api`;
}
const API_BASE_URL = configuredBaseUrl || '/api';

export const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use(
  (config) => {
    config.headers['ngrok-skip-browser-warning'] = 'true';
    const token = localStorage.getItem('token');
    if (token) config.headers.Authorization = `Bearer ${token}`;
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('gc-api-start'));
    return config;
  },
  (error) => {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('gc-api-end'));
    return Promise.reject(error);
  }
);

api.interceptors.response.use(
  (response) => {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('gc-api-end'));
    return response;
  },
  (error: AxiosError) => {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('gc-api-end'));
    if (error.response?.status === 401) {
      const url = error.config?.url || '';
      const isAuthExempt =
        url.includes('/auth/login') ||
        url.includes('/auth/me') ||
        url.includes('/auth/signup') ||
        url.includes('/auth/ambulance') ||
        url.includes('/ambulance');

      const isPathExempt =
        typeof window !== 'undefined' &&
        (window.location.pathname.includes('/login') ||
          window.location.pathname.includes('/ambulance'));

      if (!isAuthExempt && !isPathExempt) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export const authApi = {
  login: async (credentials: LoginCredentials & { username?: string; role?: string }): Promise<AuthResponse> => {
    const response = await api.post<AuthResponse>('/auth/login', credentials);
    return response.data;
  },

  getCurrentUser: async (): Promise<User | null> => {
    const response = await api.get<User>('/auth/me');
    return response.data;
  },

  signupDriver: async (data: DriverSignupData): Promise<ApiResponse<null>> => {
    const response = await api.post<ApiResponse<null>>('/auth/signup-driver', data);
    return response.data;
  },

  changePassword: async (newPassword: string): Promise<any> => {
    const response = await api.post('/auth/change-password', { newPassword });
    return response.data;
  },

  getOnboardingState: async (): Promise<OnboardingState> => {
    const response = await api.get<OnboardingState>('/auth/onboarding');
    return response.data;
  },

  updateOnboardingState: async (data: Partial<OnboardingState>): Promise<OnboardingState> => {
    const response = await api.post<OnboardingState>('/auth/onboarding', data);
    return response.data;
  },

  resetOnboardingState: async (): Promise<{ message: string }> => {
    const response = await api.post<{ message: string }>('/auth/onboarding/reset');
    return response.data;
  },

  setupAmbulancePin: async (pin: string, identifier?: string): Promise<{ success: boolean; message: string }> => {
    const response = await api.post('/auth/ambulance/setup-pin', { pin, identifier });
    return response.data;
  },

  verifyAmbulancePin: async (pin: string, identifier?: string, ambulanceId?: string): Promise<AuthResponse> => {
    const response = await api.post<AuthResponse>('/auth/ambulance/verify-pin', { pin, identifier, ambulanceId });
    return response.data;
  },

  resetAmbulancePin: async (data: { identifier: string; password: string; newPin: string }): Promise<AuthResponse> => {
    const response = await api.post<AuthResponse>('/auth/ambulance/reset-pin', data);
    return response.data;
  },

  getAmbulancePinStatus: async (identifier?: string): Promise<{
    hasPin: boolean;
    isLocked: boolean;
    lockoutRemainingSec: number;
    ambulanceNumber?: string;
    driverName?: string;
    driverId?: string;
  }> => {
    const response = await api.get('/auth/ambulance/pin-status', { params: { identifier } });
    return response.data;
  },

  enrollAmbulanceDevice: async (data?: { deviceId?: string; deviceName?: string }): Promise<{
    success: boolean;
    deviceId: string;
    status: string;
    isPaired: boolean;
    ambulanceId?: string;
    vehicleNumber?: string;
  }> => {
    const response = await api.post('/auth/ambulance/enroll-device', data || {});
    return response.data;
  },

  generateAmbulancePairingCode: async (params?: { ambulanceId?: string; vehicleNumber?: string }): Promise<{
    success: boolean;
    pairingCode: string;
    ambulanceId: string;
    vehicleNumber: string;
    hospitalName?: string;
    expiresAt: string;
    validitySec?: number;
  }> => {
    const response = await api.post('/auth/ambulance/generate-pairing-code', params || {});
    return response.data;
  },

  pairAmbulanceDevice: async (data: {
    pairingCode: string;
    deviceId: string;
    deviceName?: string;
  }): Promise<{
    success: boolean;
    deviceToken: string;
    ambulanceId: string;
    vehicleNumber: string;
    hospitalName?: string;
    message: string;
  }> => {
    const response = await api.post('/auth/ambulance/pair-device', data);
    return response.data;
  },

  getAmbulanceDeviceStatus: async (deviceId: string): Promise<{
    isPaired: boolean;
    ambulanceId?: string;
    vehicleNumber?: string;
    hospitalName?: string;
    hospitalId?: string;
    pairedAt?: string;
    assignedDriverId?: string;
  }> => {
    const response = await api.get('/auth/ambulance/device-status', { params: { deviceId } });
    return response.data;
  },

  registerAmbulanceDevice: async (data: {
    deviceId: string;
    deviceName?: string;
  }): Promise<{
    success: boolean;
    isPaired: boolean;
    ambulanceId: string;
    vehicleNumber: string;
    hospitalName?: string;
  }> => {
    const response = await api.post('/auth/ambulance/register-device', data);
    return response.data;
  },

  unpairAmbulanceDevice: async (deviceId: string): Promise<{ success: boolean; message: string }> => {
    const response = await api.post('/auth/ambulance/unpair-device', { deviceId });
    return response.data;
  },

  loginAmbulanceDriver: async (data: {
    username: string;
    password: string;
    deviceId?: string;
    ambulanceId?: string;
  }): Promise<AuthResponse & { hasPin: boolean; ambulanceId: string; vehicleNumber: string }> => {
    const response = await api.post('/auth/ambulance/driver-login', data);
    return response.data;
  },

  driverForgotPassword: async (identifier: string): Promise<{
    success: boolean;
    message: string;
    resetToken?: string;
    devOtp?: string;
    expiresAt: string;
    validityMinutes: number;
  }> => {
    const response = await api.post('/auth/driver/forgot-password', { identifier });
    return response.data;
  },

  driverVerifyResetToken: async (token: string): Promise<{
    valid: boolean;
    driverId?: string;
    maskedEmail?: string;
    token?: string;
  }> => {
    const response = await api.post('/auth/driver/verify-reset-token', { token });
    return response.data;
  },

  driverResetPassword: async (data: {
    token: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<{ success: boolean; message: string }> => {
    const response = await api.post('/auth/driver/reset-password', data);
    return response.data;
  },

  driverChangePassword: async (data: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<{ success: boolean; message: string }> => {
    const response = await api.post('/auth/driver/change-password', data);
    return response.data;
  },

  driverChangePin: async (data: {
    password: string;
    newPin: string;
  }): Promise<{ success: boolean; message: string }> => {
    const response = await api.post('/auth/driver/change-pin', data);
    return response.data;
  },

  logout: () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
  },
};

export const adminApi = {
  getTmcUsers: async (): Promise<TmcUser[]> => {
    const response = await api.get<TmcUser[]>('/admin/tmc-users');
    return response.data;
  },

  createTmc: async (data: { name: string; email: string; username: string; tmcRole: 'operator' | 'supervisor'; password?: string; sendTo?: string }): Promise<IssuedCredentials> => {
    const response = await api.post<IssuedCredentials>('/admin/tmc-users', data);
    return response.data;
  },

  resetTmcPassword: async (userId: string): Promise<IssuedCredentials> => {
    const response = await api.post<IssuedCredentials>(`/admin/tmc-users/${userId}/reset-password`);
    return response.data;
  },
  removeTmcUser: async (userId: string, reason: string): Promise<{ message: string; reason: string }> => {
    const response = await api.post<{ message: string; reason: string }>(`/admin/tmc-users/${userId}/remove`, { reason });
    return response.data;
  },

  getPendingDrivers: async (): Promise<Driver[]> => {
    const response = await api.get<Driver[]>('/admin/pending-drivers');
    return response.data;
  },

  getApprovedDrivers: async (): Promise<Driver[]> => {
    const response = await api.get<Driver[]>('/admin/approved-drivers');
    return response.data;
  },

  approveDriver: async (driverId: string): Promise<ApiResponse<null> & { driverId?: string; ambulanceId?: string; temporaryPassword?: string }> => {
    const response = await api.post<ApiResponse<null> & { driverId?: string; ambulanceId?: string; temporaryPassword?: string }>('/admin/approve-driver', { driverId });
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

  getHardwareDevices: async (): Promise<any[]> => {
    try {
      const response = await api.get<any[]>('/admin/devices');
      return response.data;
    } catch {
      return [];
    }
  },

  getLiveAmbulances: async (): Promise<any[]> => {
    const response = await api.get<any[]>('/admin/live-ambulances');
    return response.data;
  },
};

export const onboardingApi = {
  registerHospital: async (data: { name: string; email: string; phone: string; address: string; registrationNumber: string }): Promise<HospitalRegistration> => {
    const response = await api.post<HospitalRegistration>('/hospitals/register', data);
    return response.data;
  },

  getPendingHospitals: async (): Promise<HospitalRegistration[]> => {
    const response = await api.get<HospitalRegistration[]>('/tmc/pending-hospitals');
    return response.data;
  },

  getVerifiedHospitals: async (): Promise<HospitalRegistration[]> => {
    const response = await api.get<HospitalRegistration[]>('/tmc/verified-hospitals');
    return response.data;
  },

  verifyHospital: async (hospitalId: string, approved = true, reason?: string) => {
    const response = await api.post('/tmc/verify-hospital', { hospitalId, approved, reason });
    return response.data as { id: string; status: string };
  },

  createMedicalOfficer: async (data: { hospitalId?: string; hospitalName?: string; name: string; email: string; username: string; phone?: string; password?: string; sendTo?: string }): Promise<IssuedCredentials> => {
    const response = await api.post<IssuedCredentials>('/admin/medical-officers', data);
    return response.data;
  },

  getMedicalOfficers: async (): Promise<TmcUser[]> => {
    const response = await api.get<TmcUser[]>('/tmc/medical-officers');
    return response.data;
  },

  resetMedicalOfficerPassword: async (userId: string): Promise<IssuedCredentials> => {
    const response = await api.post<IssuedCredentials>(`/tmc/medical-officers/${userId}/reset-password`);
    return response.data;
  },
  removeMedicalOfficer: async (userId: string, reason: string): Promise<{ message: string; emailSent?: boolean; emailSentTo?: string }> => {
    const response = await api.post<{ message: string; emailSent?: boolean; emailSentTo?: string }>(`/tmc/medical-officers/${userId}/remove`, { reason });
    return response.data;
  },

  getPendingDrivers: async (): Promise<Driver[]> => {
    const response = await api.get<Driver[]>('/medical-officer/pending-drivers');
    return response.data;
  },

  approveDriver: async (driverId: string, ambulanceId?: string): Promise<IssuedCredentials> => {
    const response = await api.post<IssuedCredentials>('/medical-officer/approve-driver', { driverId, ambulanceId });
    return response.data;
  },
};

export const mapApi = {
  getNearbyHospitals: async (latitude: number, longitude: number, options?: { radiusKm?: number; search?: string; limit?: number; offset?: number }): Promise<DynamicHospital[]> => {
    const response = await api.get<DynamicHospital[]>('/map/dynamic-hospitals', { params: { latitude, longitude, ...options } });
    return response.data;
  },

  getDynamicHospitals: async (
    latitude: number,
    longitude: number,
    options?: {
      radiusKm?: number;
      search?: string;
      limit?: number;
      offset?: number;
      minLat?: number;
      minLng?: number;
      maxLat?: number;
      maxLng?: number;
      hospitalType?: string;
      forceRefresh?: boolean;
    }
  ): Promise<DynamicHospital[]> => {
    const response = await api.get<DynamicHospital[]>('/map/dynamic-hospitals', { params: { latitude, longitude, ...options } });
    return response.data;
  },

  getRoute: async (originLat: number, originLng: number, destLat: number, destLng: number): Promise<Route> => {
    const response = await api.get<Route>('/map/route', { params: { originLat, originLng, destLat, destLng } });
    return response.data;
  },

  getTrafficStatus: async (): Promise<TrafficStatus> => {
    const response = await api.get<TrafficStatus>('/map/traffic/status');
    return response.data;
  },

  getTrafficIncidents: async (bounds: { minLat: number; minLng: number; maxLat: number; maxLng: number }): Promise<TrafficIncidentsResponse> => {
    const response = await api.get<TrafficIncidentsResponse>('/map/traffic/incidents', { params: bounds });
    return response.data;
  },

  getMyLocation: async (): Promise<{ latitude: number; longitude: number; city: string; region: string; country: string; source: string }> => {
    const response = await api.get('/map/my-location');
    return response.data;
  },

  getTrafficFlowTileUrlTemplate: (): string => {
    return `${API_BASE_URL}/map/traffic/flow-tile/{z}/{x}/{y}.png`;
  },
};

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
      sessionId?: string;
      replaceTripId?: string;
      ambulanceNumber?: string;
      routeCoordinates?: [number, number][];
    }
  ): Promise<Trip> => {
    let driverContext: { id?: string; name?: string; ambulanceNumber?: string } = {};
    try {
      const rawUser = localStorage.getItem('user');
      if (rawUser) {
        const parsedUser = JSON.parse(rawUser);
        driverContext = { id: parsedUser.id, name: parsedUser.name, ambulanceNumber: parsedUser.ambulanceNumber };
      }
    } catch { /* ignore */ }

    const response = await api.post<Trip>('/trip/start', {
      hospitalId,
      latitude: location.latitude,
      longitude: location.longitude,
      driverId: driverContext.id,
      driverName: driverContext.name,
      ambulanceNumber: details?.ambulanceNumber || driverContext.ambulanceNumber,
      ...details,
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
      newRouteCoordinates?: [number, number][];
      distanceKm?: number;
    }
  ) => {
    const response = await api.post('/trip/route-switch', { tripId, ...payload });
    return response.data as { status: string; switchCount?: number; lastSwitchedAt?: string };
  },

  changeHospital: async (
    tripId: string,
    payload: {
      hospitalId?: string;
      hospitalName: string;
      hospitalAddress?: string;
      destination: { latitude: number; longitude: number };
      route?: { distanceKm?: number; etaMin?: number };
      routeCoordinates?: [number, number][];
    }
  ) => {
    const response = await api.post('/trip/change-hospital', { tripId, ...payload });
    return response.data as { success: boolean; trip: any };
  },

  getRouteConflicts: async () => {
    const response = await api.get('/trip/route-conflicts');
    return response.data as { count: number; conflicts: any[] };
  },

  sendEmergencyCommand: async (payload: { ambulance_id: string; emergency: boolean; timestamp?: number; trip_id?: string }) => {
    const response = await api.post('/trip/emergency-command', payload, { timeout: 7000 });
    return response.data as {
      status: 'ACKNOWLEDGED' | 'CONTROLLER_NOT_RESPONDING';
      message: string;
      priority_granted: boolean;
      controller_status?: string;
      ambulance_id?: string;
    };
  },

  triggerManualAlert: async (tripId: string, payload?: { reason?: string; latitude?: number; longitude?: number }) => {
    const response = await api.post('/trip/manual-alert', { tripId, ...payload }, { timeout: 8000 });
    return response.data as { status: string; tripId: string; reason?: string };
  },

  clearManualAlert: async (tripId: string, payload?: { reason?: string }) => {
    const response = await api.post('/trip/manual-alert-clear', { tripId, ...payload }, { timeout: 8000 });
    return response.data as { status: string; tripId: string; reason?: string };
  },

  triggerHardwareButton: async (tripId: string, payload: { deviceId: string; reason?: string; latitude?: number; longitude?: number; pressedAt?: number; deviceToken?: string }) => {
    const response = await api.post('/trip/hardware-button', { tripId, deviceId: payload.deviceId, reason: payload.reason, latitude: payload.latitude, longitude: payload.longitude, pressedAt: payload.pressedAt }, { headers: payload.deviceToken ? { 'x-device-token': payload.deviceToken } : undefined });
    return response.data as { status: string; tripId: string; reason?: string };
  },

  updateLocation: async (
    tripId: string,
    location: Location & {
      heading?: number;
      gpsAccuracyM?: number;
      batteryLevel?: number;
      signalType?: string;
      speedKmh?: number;
      movementMode?: 'REAL_GPS' | 'SIMULATION';
      routeDistanceTravelledKm?: number;
      simulationStatus?: 'IDLE' | 'RUNNING' | 'PAUSED' | 'STOPPED' | 'COMPLETED';
      simulationSpeedKmh?: number;
      simulationTraveledMeters?: number;
    }
  ) => {
    const response = await api.post('/trip/location-update', {
      tripId,
      latitude: location.latitude,
      longitude: location.longitude,
      timestamp: location.timestamp,
      heading: location.heading,
      speedKmh: location.speedKmh,
      movementMode: location.movementMode,
      routeDistanceTravelledKm: location.routeDistanceTravelledKm,
      gpsAccuracyM: location.gpsAccuracyM,
      batteryLevel: location.batteryLevel,
      signalType: location.signalType,
      simulationStatus: location.simulationStatus,
      simulationSpeedKmh: location.simulationSpeedKmh,
      simulationTraveledMeters: location.simulationTraveledMeters,
    });
    return response.data as {
      status: string;
      autoEnded?: boolean;
      ignored?: boolean;
      reason?: string;
      message?: string;
      distanceToDestinationKm?: number;
      distanceTravelledKm?: number;
      remainingEtaMin?: number;
      speedKmh?: number;
      movementMode?: string;
      arrivalSummary?: {
        tripId?: string;
        hospitalName?: string;
        arrivedAt?: string;
        totalDistanceKm?: number;
        totalDurationMin?: number;
      };
    };
  },

  endTrip: async (tripId: string): Promise<ApiResponse<null>> => {
    const response = await api.post<ApiResponse<null>>('/trip/end', { tripId });
    return response.data;
  },

  getStatus: async (tripId: string): Promise<any> => {
    const response = await api.get('/trip/status/' + tripId);
    return response.data;
  },

  getHistory: async (): Promise<any[]> => {
    const response = await api.get('/trip/history');
    return response.data;
  },

  submitExplanation: async (tripId: string, payload: { reasonCategory: string; explanationText: string; incidentId?: string }) => {
    const response = await api.post('/trip/driver-explanation', { tripId, ...payload });
    return response.data;
  },

  requestDestinationChange: async (tripId: string, payload: { newHospitalId: string; newHospitalName?: string; reason: string }) => {
    const response = await api.post('/trip/request-destination-change', { tripId, ...payload });
    return response.data;
  },

  decideDestinationChange: async (tripId: string, payload: { approved: boolean; notes?: string }) => {
    const response = await api.post('/trip/decide-destination-change', { tripId, ...payload });
    return response.data;
  },

  getIncidents: async (params?: { tripId?: string; severity?: string; alertType?: string; resolved?: boolean; limit?: number }) => {
    const response = await api.get('/trip/incidents', { params });
    return response.data;
  },

  verifyIncident: async (incidentId: string, payload: { status: string; notes?: string }) => {
    const response = await api.post(`/trip/incidents/${incidentId}/verify`, payload);
    return response.data;
  },
};

export const driverApi = {
  getProfile: async () => {
    const response = await api.get('/driver/profile');
    return response.data;
  },
  updateProfile: async (payload: {
    name?: string;
    mobileNumber?: string;
    phone?: string;
    address?: string;
    city?: string;
    state?: string;
    pincode?: string;
    dob?: string;
    gender?: string;
    avatarUrl?: string;
  }) => {
    const response = await api.put('/driver/profile', payload);
    return response.data;
  },
};

export const medicalOfficerApi = {
  getPendingDrivers: async (): Promise<Driver[]> => {
    const response = await api.get<Driver[]>('/medical-officer/pending-drivers');
    return response.data;
  },
  approveDriver: async (driverId: string, ambulanceId?: string): Promise<IssuedCredentials & { message: string }> => {
    const response = await api.post<IssuedCredentials & { message: string }>('/medical-officer/approve-driver', { driverId, ambulanceId });
    return response.data;
  },
  deleteDriver: async (driverId: string): Promise<{ message: string }> => {
    const response = await api.delete<{ message: string }>(`/medical-officer/drivers/${driverId}`);
    return response.data;
  },
  getHospitals: async (): Promise<any[]> => {
    const response = await api.get('/medical-officer/hospitals');
    return response.data;
  },
  getAmbulances: async (): Promise<any[]> => {
    const response = await api.get('/medical-officer/ambulances');
    return response.data;
  },
  getDrivers: async (): Promise<any[]> => {
    const response = await api.get('/medical-officer/drivers');
    return response.data;
  },
  getTripLogs: async (): Promise<any[]> => {
    const response = await api.get('/medical-officer/trip-logs');
    return response.data;
  },
  getAuditLogs: async (): Promise<any[]> => {
    const response = await api.get('/medical-officer/audit-logs');
    return response.data;
  },
  registerDriver: async (data: any): Promise<any> => {
    const response = await api.post('/medical-officer/register-driver', data);
    return response.data;
  },
  registerAmbulance: async (data: any): Promise<any> => {
    const response = await api.post('/medical-officer/register-ambulance', data);
    return response.data;
  },
  assignDriver: async (driverId: string, ambulanceId: string): Promise<any> => {
    const response = await api.post('/medical-officer/assign-driver', { driverId, ambulanceId });
    return response.data;
  },
};

export const tmcApi = {
  getStats: async (): Promise<any> => {
    const response = await api.get('/tmc/stats');
    return response.data;
  },
  getAmbulances: async (): Promise<any[]> => {
    const response = await api.get('/tmc/ambulances');
    return response.data;
  },
  getSignals: async (): Promise<any[]> => {
    const response = await api.get('/tmc/signals');
    return response.data;
  },
  createSignal: async (data: { id?: string; name: string; location?: string; latitude: number; longitude: number; status?: string; junctionId?: string }): Promise<any> => {
    const response = await api.post('/tmc/signals', data);
    return response.data;
  },
  updateSignal: async (signalId: string, data: { name?: string; location?: string; latitude?: number; longitude?: number; status?: string; junctionId?: string }): Promise<any> => {
    const response = await api.put(`/tmc/signals/${signalId}`, data);
    return response.data;
  },
  updateSignalStatus: async (signalId: string, status: string): Promise<any> => {
    const response = await api.patch(`/tmc/signals/${signalId}/status`, { status });
    return response.data;
  },
  deleteSignal: async (signalId: string): Promise<any> => {
    const response = await api.delete(`/tmc/signals/${signalId}`);
    return response.data;
  },
  getAlerts: async (): Promise<any[]> => {
    const response = await api.get('/tmc/alerts');
    return response.data;
  },
  getReports: async (): Promise<any[]> => {
    const response = await api.get('/tmc/reports');
    return response.data;
  },
  getActivityLog: async (): Promise<any[]> => {
    const response = await api.get('/tmc/activity-log');
    return response.data;
  },
  reportSoftwareError: async (payload: { deviceId: string; error: string; severity?: string }): Promise<any> => {
    const response = await api.post('/tmc/software-error-reports', payload);
    return response.data;
  },
  getCorridors: async (): Promise<any[]> => {
    const response = await api.get('/tmc/corridors');
    return response.data;
  },
  getLiveTrips: async (): Promise<any[]> => {
    const response = await api.get('/admin/live-ambulances');
    return response.data;
  },
};

export const adminExtApi = {
  getOverview: async (): Promise<any> => {
    const response = await api.get('/admin/overview');
    return response.data;
  },
  getHospitals: async (): Promise<any[]> => {
    try { const r = await api.get('/admin/hospitals'); return r.data; } catch { return []; }
  },
  getMedicalOfficers: async (): Promise<any[]> => {
    try { const r = await api.get('/admin/medical-officers'); return r.data; } catch { return []; }
  },
  getAmbulances: async (): Promise<any[]> => {
    try { const r = await api.get('/admin/ambulances'); return r.data; } catch { return []; }
  },
  getAuditLogs: async (): Promise<any[]> => {
    try { const r = await api.get('/admin/audit-logs'); return r.data; } catch { return []; }
  },
  getSoftwareErrorReports: async (): Promise<any[]> => {
    const response = await api.get('/admin/software-error-reports');
    return response.data;
  },
};

export const problemStatementApi = {
  list: async (params?: { domain?: string; status?: string; search?: string }): Promise<ProblemStatement[]> => {
    const response = await api.get('/problem-statements', { params });
    return response.data;
  },
  get: async (id: string): Promise<ProblemStatement> => {
    const response = await api.get(`/problem-statements/${id}`);
    return response.data;
  },
  create: async (data: ProblemStatementInput): Promise<ProblemStatement> => {
    const response = await api.post('/problem-statements', data);
    return response.data;
  },
  update: async (id: string, data: Partial<ProblemStatementInput>): Promise<ProblemStatement> => {
    const response = await api.put(`/problem-statements/${id}`, data);
    return response.data;
  },
  delete: async (id: string): Promise<any> => {
    const response = await api.delete(`/problem-statements/${id}`);
    return response.data;
  },
  select: async (id: string, payload: { team_id: string; team_name: string; team_domain: string }): Promise<{ status: string; message: string; statement: ProblemStatement }> => {
    const response = await api.post(`/problem-statements/${id}/select`, payload);
    return response.data;
  },
  unselect: async (id: string, payload: { team_id: string }): Promise<{ status: string; message: string; statement: ProblemStatement }> => {
    const response = await api.post(`/problem-statements/${id}/unselect`, payload);
    return response.data;
  },
  reset: async (id: string): Promise<{ status: string; message: string; statement: ProblemStatement }> => {
    const response = await api.post(`/problem-statements/${id}/reset`);
    return response.data;
  },
  seed: async (): Promise<{ status: string; message: string; count: number }> => {
    const response = await api.post('/problem-statements/seed');
    return response.data;
  },
};

export const roadIncidentApi = {
  list: async (status: string = 'ACTIVE'): Promise<any[]> => {
    const response = await api.get('/map/road-incidents', { params: { status } });
    return Array.isArray(response.data) ? response.data : [];
  },
  report: async (payload: {
    type: string;
    severity: string;
    latitude: number;
    longitude: number;
    roadName?: string;
    area?: string;
    description: string;
  }): Promise<any> => {
    const response = await api.post('/map/road-incidents', payload);
    return response.data;
  },
  resolve: async (incidentId: string): Promise<any> => {
    const response = await api.patch(`/map/road-incidents/${incidentId}/resolve`);
    return response.data;
  },
};

export const reportsApi = {
  getAnalytics: async (): Promise<any> => {
    const response = await api.get('/reports/analytics');
    return response.data;
  },
};

export const backupApi = {
  getStatus: async (): Promise<any> => {
    const response = await api.get('/admin/backup/status');
    return response.data;
  },
  getHistory: async (): Promise<any[]> => {
    const response = await api.get('/admin/backup/history');
    return Array.isArray(response.data) ? response.data : [];
  },
  createBackup: async (payload: { note?: string; encrypt?: boolean } = {}): Promise<any> => {
    const response = await api.post('/admin/backup/create', payload, { timeout: 180000 });
    return response.data;
  },
  verifyBackup: async (backupId: string): Promise<any> => {
    const response = await api.post(`/admin/backup/verify/${backupId}`);
    return response.data;
  },
  restoreBackup: async (payload: {
    backup_id: string;
    target_database?: string;
    confirm: boolean;
    confirmation_text: string;
  }): Promise<any> => {
    const response = await api.post('/admin/backup/restore', payload, { timeout: 300000 });
    return response.data;
  },
  downloadBackupBlob: async (backupId: string, filename: string): Promise<void> => {
    const response = await api.get(`/admin/backup/download/${backupId}`, { responseType: 'blob' });
    const blob = new Blob([response.data]);
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(downloadUrl);
  },
  deleteBackup: async (backupId: string): Promise<any> => {
    const response = await api.delete(`/admin/backup/${backupId}`);
    return response.data;
  },
};

export default api;
