// User roles
export type UserRole = 'admin' | 'driver' | 'medical-officer' | 'tmc' | 'tmc-operator' | 'tmc-supervisor';

export type DriverStatus = 'pending' | 'approved' | 'rejected' | 'disabled' | 'active';
export type TripStatus = 'active' | 'completed' | 'cancelled';

export interface User {
  id: string;
  email: string;
  role: UserRole;
  name: string;
  avatarUrl?: string;
  hospitalId?: string;
  driverId?: string;
  ambulanceId?: string;
  ambulanceNumber?: string;
  username?: string;
  mustChangePassword?: boolean;
}

export interface Driver {
  id: string;
  name: string;
  email: string;
  phone: string;
  licenseId: string;
  ambulanceNumber?: string;
  ambulanceId?: string;
  driverId?: string;
  status: DriverStatus;
  currentLocation?: Location;
  currentTripId?: string;
  createdAt?: string;
  updatedAt?: string;
  removalReason?: string;
  removedAt?: string;
}

export interface Hospital {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  distance?: number;
  duration?: string;
}

export interface Location {
  latitude: number;
  longitude: number;
  timestamp: number;
  gpsAccuracyM?: number;
  batteryLevel?: number;
  signalType?: string;
}

export interface Trip {
  id: string;
  driverId: string;
  driverName: string;
  ambulanceNumber: string;
  hospitalId: string;
  hospitalName: string;
  startLocation: Location;
  endLocation: Location;
  status: TripStatus;
  startedAt: string;
  completedAt?: string;
  eta?: string;
}

export interface DriverHospital {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  distanceKm: number;
  etaMin: number;
  isPreferred: boolean;
}

export interface Route {
  polyline: string;
  distance: string;
  duration: string;
  steps: RouteStep[];
}

export interface RouteStep {
  instruction: string;
  distance: string;
  duration: string;
}

export interface LoginCredentials {
  email?: string;
  username?: string;
  password: string;
  role?: string;
  driverId?: string;
  ambulanceId?: string;
}

export interface DriverSignupData {
  name: string;
  email: string;
  phone: string;
  licenseId: string;
  ambulanceNumber: string;
  password: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export interface IssuedCredentials {
  id?: string;
  name?: string;
  email?: string;
  driverId?: string;
  ambulanceId?: string;
  hospitalId?: string;
  hospitalName?: string;
  username: string;
  role?: string;
  temporaryPassword?: string;
  emailSent?: boolean;
  emailSentTo?: string;
  message?: string;
  status?: string;
}

export interface TmcUser {
  id: string;
  name: string;
  email: string;
  username: string;
  role: 'tmc' | 'tmc-operator' | 'tmc-supervisor' | 'medical-officer';
  status: string;
  createdAt?: string;
  updatedAt?: string;
  hospitalId?: string;
}

export interface HospitalRegistration {
  id: string;
  name: string;
  email: string;
  status: string;
  registrationNumber: string;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
}


export interface TrafficStatus {
  status: 'CONFIGURED' | 'UNCONFIGURED' | 'ERROR';
  provider: string;
  hasApiKey: boolean;
  message: string;
  lastChecked: number;
}

export interface TrafficIncident {
  id: string;
  type: string;
  iconCategory: number;
  description: string;
  severity: 'Minor' | 'Moderate' | 'Major' | 'Severe / Blocking';
  coordinates: [number, number];
  lineCoordinates?: [number, number][];
  fromRoad?: string;
  toRoad?: string;
  startTime?: string;
  endTime?: string;
  lengthMeters?: number;
}

export interface TrafficIncidentsResponse {
  configured: boolean;
  provider: string;
  count: number;
  incidents: TrafficIncident[];
  message?: string;
  lastUpdated: number;
}

export interface DynamicHospital {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  straightLineDistanceKm: number;
  distance: number;
  distance_km: number;
  roadDistanceKm?: number;
  duration?: string;
  estimated_duration?: string;
  estimatedDurationMin?: number;
  isVerified?: boolean;
  type?: string;
  phone?: string;
  traumaLevel?: string;
  icuAvailable?: boolean;
  source: 'OVERPASS_OSM' | 'NOMINATIM_OSM' | 'REGISTERED';
}
