// User roles
export type UserRole = 'admin' | 'driver';

// Driver status
export type DriverStatus = 'pending' | 'approved' | 'rejected' | 'disabled';

// Trip status
export type TripStatus = 'active' | 'completed' | 'cancelled';

// User interface
export interface User {
  id: string;
  email: string;
  role: UserRole;
  name: string;
}

// Driver interface
export interface Driver {
  id: string;
  name: string;
  email: string;
  phone: string;
  licenseId: string;
  ambulanceNumber?: string;
  status: DriverStatus;
  createdAt?: string;
  updatedAt?: string;
}

// Hospital interface
export interface Hospital {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  distance?: number;
  duration?: string;
}

// Location interface
export interface Location {
  latitude: number;
  longitude: number;
  timestamp: number;
  gpsAccuracyM?: number;
  batteryLevel?: number;
  signalType?: string;
}

// Trip interface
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

// Route interface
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

// Auth interfaces
export interface LoginCredentials {
  email: string;
  password: string;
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

// API Response wrapper
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
}
