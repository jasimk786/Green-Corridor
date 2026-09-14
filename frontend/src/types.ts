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

export interface AuthResponse {
  token: string;
  user: User;
}

export interface User {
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
  polyline: string;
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
  username: string;
  password: string;
  message?: string;
}

export interface HospitalRegistration {
  name: string;
  email: string;
  phone: string;
  address: string;
  registrationNumber: string;
}

export interface TmcUser {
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