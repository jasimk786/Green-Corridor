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
  ambulanceNumber?: string;
  password: string;
}

export type { TrafficStatus, TrafficIncident, TrafficIncidentsResponse, DynamicHospital } from './types/index';
export type OnboardingState = Record<string, unknown>;

export interface AuthResponse {
  ambulanceId?: string;
  vehicleNumber?: string;
  token: string;
  user: User;
}

export interface User {
  avatarUrl?: string;
  address?: string;
  assignedAmbulanceId?: string;
  ambulanceId?: string;
  vehicleNumber?: string;
  hospitalName?: string;
  hospitalId?: string;
  driverId?: string;
  username?: string;
  mustChangePassword?: boolean;
  id: string;
  name: string;
  email: string;
  phone: string;
  licenseId: string;
  ambulanceNumber?: string;
  role: UserRole;
  status: string;
  createdAt?: string;
  updatedAt?: string;
}

export type UserRole = 'admin' | 'driver' | 'medical-officer' | 'tmc' | 'tmc-operator' | 'tmc-supervisor';

export interface Driver extends User {
  _id?: string;
  mobileNumber?: string;
  city?: string;
  state?: string;
  pincode?: string;
  driverId: string;
  ambulanceId: string;
  ambulanceNumber: string;
}

export interface Hospital {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  registrationNumber?: string;
}

export interface Route {
  coordinates: [number, number][];
  distanceKm: number;
  durationMin: number;
  engine: string;
  polyline?: string;
  distance: string;
  duration: string;
  steps: string[];
}

export interface Trip {
  id: string;
  status: string;
  startLocation: string;
  endLocation: string;
  startedAt?: string;
  completedAt?: string;
  driver?: Driver;
  hospital?: Hospital;
}

export interface Location {
  latitude: number;
  longitude: number;
  timestamp: number;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
}

export interface IssuedCredentials {
  role?: string;
  id?: string;
  name?: string;
  email?: string;
  driverId?: string;
  ambulanceId?: string;
  hospitalId?: string;
  hospitalName?: string;
  username: string;
  password?: string;
  temporaryPassword?: string;
  emailSent?: boolean;
  emailSentTo?: string;
  message?: string;
  status?: string;
}

export interface HospitalRegistration {
  id: string;
  status: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  registrationNumber: string;
}

export interface TmcUser {
  hospitalName?: string;
  createdAt?: string;
  updatedAt?: string;
  removalReason?: string;
  id: string;
  name: string;
  email: string;
  username: string;
  role: string;
  status: string;
}

export interface TmcStats {
  activeEmergencies: number;
  ambulances: number;
  signals: number;
  alerts: number;
}

export interface TeamSelectionItem {
  team_id: string;
  team_name: string;
  team_domain: string;
  selected_at?: string;
}

export interface ProblemStatement {
  _id?: string;
  id: string;
  code: string;
  title: string;
  description: string;
  domain: string;
  max_limit: number;
  selected_count: number;
  selected_teams: TeamSelectionItem[];
  is_limit_reached: boolean;
  available_slots: number;
  sponsor?: string;
  difficulty?: string;
  tags?: string[];
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface ProblemStatementInput {
  code?: string;
  title: string;
  description: string;
  domain: string;
  max_limit: number;
  sponsor?: string;
  difficulty?: string;
  tags?: string[];
  is_active?: boolean;
}
