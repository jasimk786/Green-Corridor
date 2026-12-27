/* eslint-disable react-refresh/only-export-components */
 import React, { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { useAuth } from './AuthContext';
import { useToast } from '@/hooks/use-toast';
import type { User } from '@/types';
import api from '@/services/api';
import { realtimeService } from '@/services/realtimeService';

export interface MOHospital {
  id: string;
  name: string;
  type: string;
  address: string;
  contactNumber: string;
  email: string;
  latitude: number;
  longitude: number;
  emergencyDetails: string;
  numberOfAmbulances: number;
  status: 'Active' | 'Inactive';
}

export interface MOAmbulance {
  id: string;
  vehicleNumber: string;
  vehicleType: string;
  gcComponentIds: string;
  details: string;
  assignedDriverId: string;
  status: 'Available' | 'On Trip' | 'Emergency' | 'Maintenance' | 'Inactive';
}

export interface MODriver {
  driverId?: string;
  _id?: string;
  id: string;
  name: string;
  photoUrl: string;
  mobileNumber: string;
  address: string;
  licenseNumber: string;
  licenseExpiry: string;
  assignedAmbulanceId: string;
  status: 'Active' | 'Inactive';
}

export interface MOAuditLog {
  id: string;
  timestamp: string;
  officerName: string;
  role: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string;
  module: string;
}

interface MOContextType {
  removeDriver: (id: string, reason: string) => Promise<void>;
  hospitals: MOHospital[];
  ambulances: MOAmbulance[];
  drivers: MODriver[];
  auditLogs: MOAuditLog[];
  trips: any[];
  user: User | null;
  logAudit: (action: string, entityType: string, entityId: string, reason: string, role: string, module: string) => void;
  updateHospital: (id: string, data: Partial<MOHospital>, reason: string) => void;
  updateAmbulance: (id: string, data: Partial<MOAmbulance>, reason: string) => void;
  updateDriver: (id: string, data: Partial<MODriver>, reason: string) => void;
  recordLogin: () => void;
  recordLogout: () => void;
  logEmergencyActivation: (emergencyId: string, details: string) => void;
  logCorridorActivation: (corridorId: string, type: 'green' | 'blue', from: string, to: string) => void;
  logSignalControl: (signalId: string, action: 'changed' | 'override') => void;
  logDeviceEvent: (deviceId: string, event: string, details: string) => void;
  logUserActivity: (action: string, targetUserId: string) => void;
  refreshData: () => Promise<void>;
  isDataLoaded: boolean;
}

const defaultHospitals: MOHospital[] = [
  {
    id: 'H-001',
    name: 'City General Hospital',
    type: 'Government',
    address: '123 Main St',
    contactNumber: '555-0100',
    email: 'contact@citygen.gov',
    latitude: 40.7128,
    longitude: -74.006,
    emergencyDetails: 'Level 1 Trauma Center',
    numberOfAmbulances: 5,
    status: 'Active',
  },
];

const defaultAmbulances: MOAmbulance[] = [
  {
    id: 'AMB-101',
    vehicleNumber: 'KA-01-AB-1234',
    vehicleType: 'Advanced Life Support',
    gcComponentIds: 'GC-TX-001, GC-RX-001',
    details: 'Fitted with ventilator and defib',
    assignedDriverId: 'DRV-001',
    status: 'Available',
  },
  {
    id: 'AMB-102',
    vehicleNumber: 'KA-01-CD-5678',
    vehicleType: 'Basic Life Support',
    gcComponentIds: 'GC-TX-002',
    details: 'Standard equipment',
    assignedDriverId: 'DRV-002',
    status: 'On Trip',
  },
];

const defaultDrivers: MODriver[] = [
  {
    id: 'DRV-001',
    name: 'Rajesh Kumar',
    photoUrl: '',
    mobileNumber: '9876543210',
    address: '45 Layout, City',
    licenseNumber: 'KA0120101234567',
    licenseExpiry: '2028-05-20',
    assignedAmbulanceId: 'AMB-101',
    status: 'Active',
  },
  {
    id: 'DRV-002',
    name: 'Arun Sharma',
    photoUrl: '',
    mobileNumber: '9876543211',
    address: '12 Nagar, City',
    licenseNumber: 'KA0120107654321',
    licenseExpiry: '2026-10-15',
    assignedAmbulanceId: 'AMB-102',
    status: 'Active',
  },
];

const defaultAuditLogs: MOAuditLog[] = [
  {
    id: 'LOG-001',
    timestamp: new Date(Date.now() - 86400000).toISOString(),
    officerName: 'System',
    role: 'admin',
    action: 'System Configuration',
    entityType: 'System',
    entityId: 'INIT',
    reason: 'Audit system initialized',
    module: 'AdminDashboard',
  },
];

const MedicalOfficerContext = createContext<MOContextType | undefined>(undefined);

export const MedicalOfficerProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const { toast } = useToast();

  const [hospitals, setHospitals] = useState<MOHospital[]>(defaultHospitals);
  const [ambulances, setAmbulances] = useState<MOAmbulance[]>(defaultAmbulances);
  const [drivers, setDrivers] = useState<MODriver[]>(defaultDrivers);
  const [auditLogs, setAuditLogs] = useState<MOAuditLog[]>(defaultAuditLogs);
  const [trips, setTrips] = useState<any[]>([]);

  const [isDataLoaded, setIsDataLoaded] = useState(false);

  const fetchBackendData = useCallback(async () => {
    try {
      const [hospitalsRes, ambulancesRes, driversRes, tripsRes, auditsRes] = await Promise.allSettled([
        api.get<MOHospital[]>('/medical-officer/hospitals'),
        api.get<MOAmbulance[]>('/medical-officer/ambulances'),
        api.get<MODriver[]>('/medical-officer/drivers'),
        api.get<any[]>('/medical-officer/trip-logs'),
        api.get<MOAuditLog[]>('/medical-officer/audit-logs'),
      ]);
      if (hospitalsRes.status === 'fulfilled' && Array.isArray(hospitalsRes.value.data) && hospitalsRes.value.data.length > 0)
        setHospitals(hospitalsRes.value.data);
      if (ambulancesRes.status === 'fulfilled' && Array.isArray(ambulancesRes.value.data) && ambulancesRes.value.data.length > 0)
        setAmbulances(ambulancesRes.value.data);
      if (driversRes.status === 'fulfilled' && Array.isArray(driversRes.value.data) && driversRes.value.data.length > 0) {
        const normalizedDrivers = driversRes.value.data.map(d => ({
          ...d,
          status: /active|approved/i.test(String(d.status || '')) ? ('Active' as const) : ('Inactive' as const)
        }));
        setDrivers(normalizedDrivers);
      }
      if (tripsRes.status === 'fulfilled' && Array.isArray(tripsRes.value.data)) {
        setTrips(tripsRes.value.data);
      }
      if (auditsRes.status === 'fulfilled' && Array.isArray(auditsRes.value.data) && auditsRes.value.data.length > 0)
        setAuditLogs(auditsRes.value.data);
    } catch { /* fall through to defaults */ } finally {
      setIsDataLoaded(true);
    }
  }, []);

  useEffect(() => { void fetchBackendData(); }, [fetchBackendData]);

  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const handleProfileSync = (data: any) => {
      if (!data) return;
      setDrivers((prev) =>
        prev.map((d) => {
          const match =
            (data.driverId && (d.id === data.driverId || d.driverId === data.driverId)) ||
            (data.id && (d.id === data.id || d._id === data.id));
          if (match) {
            return {
              ...d,
              name: data.name || d.name,
              mobileNumber: data.mobileNumber || data.phone || d.mobileNumber,
              address: data.address || d.address,
              photoUrl: data.avatarUrl !== undefined ? data.avatarUrl : d.photoUrl,
              assignedAmbulanceId: data.ambulanceId || d.assignedAmbulanceId,
            };
          }
          return d;
        })
      );
    };

    realtimeService.subscribe('driver:profile_updated', handleProfileSync);
    return () => {
      realtimeService.unsubscribe('driver:profile_updated', handleProfileSync);
    };
  }, []);

  const logAudit = (action: string, entityType: string, entityId: string, reason: string, role: string, module: string) => {
    const newLog: MOAuditLog = {
      id: `LOG-${Date.now()}`,
      timestamp: new Date().toISOString(),
      officerName: user?.name || `Unknown ${role}`,
      role,
      action,
      entityType,
      entityId,
      reason,
      module,
    };

    setAuditLogs(prev => {
      const updated = [newLog, ...prev];
      return updated.length > 500 ? updated.slice(0, 500) : updated;
    });
  };

  const recordLogin = () => {
    logAudit('Login', 'User', user?.id || 'current-user', 'User logged into the system', user?.role || 'unknown', 'AuthContext');
  };

  const recordLogout = () => {
    logAudit('Logout', 'User', user?.id || 'current-user', 'User logged out of the system', user?.role || 'unknown', 'AuthContext');
  };

  const updateHospital = async (id: string, data: Partial<MOHospital>, reason: string) => {
    if (!reason || reason.trim().length === 0) {
      toast({
        title: 'Validation Error',
        description: 'A reason is required for hospital updates',
        variant: 'destructive',
      });
      return;
    }

    try {
      await api.put(`/medical-officer/hospitals/${id}`, data);
      setHospitals(prev => prev.map(h => (h.id === id || (h as any)._id === id ? { ...h, ...data } : h)));
      logAudit('Updated Hospital', 'Hospital', id, reason, user?.role || 'medical-officer', 'MedicalOfficerContext');
    } catch (err) {
      console.error('Failed to update hospital:', err);
      toast({
        title: 'Update Failed',
        description: 'Could not save hospital changes to server.',
        variant: 'destructive',
      });
    }
  };

  const updateAmbulance = (id: string, data: Partial<MOAmbulance>, reason: string) => {
    if (!reason || reason.trim().length === 0) {
      toast({
        title: 'Validation Error',
        description: 'A reason is required for ambulance updates',
        variant: 'destructive',
      });
      return;
    }

    setAmbulances(prev => prev.map(a => (a.id === id ? { ...a, ...data } : a)));
    logAudit('Updated Ambulance', 'Ambulance', id, reason, user?.role || 'medical-officer', 'MedicalOfficerContext');
  };

  const updateDriver = async (id: string, data: Partial<MODriver>, reason: string) => {
    if (!reason || reason.trim().length === 0) {
      toast({
        title: 'Validation Error',
        description: 'A reason is required for driver updates',
        variant: 'destructive',
      });
      return;
    }

    setDrivers(prev => prev.map(d => (d.id === id ? { ...d, ...data } : d)));
    try {
      await api.put(`/medical-officer/drivers/${id}`, data);
    } catch (err: any) {
      console.warn('Backend update driver returned:', err?.response?.data || err?.message);
    }
    logAudit('Updated Driver', 'Driver', id, reason, user?.role || 'medical-officer', 'MedicalOfficerContext');
  };

  const removeDriver = async (id: string, reason: string) => {
    if (!reason || reason.trim().length === 0) {
      toast({
        title: 'Validation Error',
        description: 'A reason is required to remove a driver',
        variant: 'destructive',
      });
      return;
    }
    
    try {
      await api.delete(`/medical-officer/drivers/${id}`);
      setDrivers(prev => prev.filter(d => d.id !== id));
      logAudit('Removed Driver', 'Driver', id, reason, user?.role || 'medical-officer', 'MedicalOfficerContext');
      toast({ title: 'Success', description: 'Driver was permanently removed from the system.' });
    } catch (err: any) {
      toast({ title: 'Error', description: err.response?.data?.detail || 'Failed to remove driver', variant: 'destructive' });
    }
  };

  const logEmergencyActivation = (emergencyId: string, details: string) => {
    logAudit('Emergency Activation', 'Emergency', emergencyId, details || 'Emergency activated', user?.role || 'medical-officer', 'TMCDashboard');
  };

  const logCorridorActivation = (corridorId: string, type: 'green' | 'blue', from: string, to: string) => {
    logAudit(
      'Corridor Activation',
      'Corridor',
      corridorId,
      `${type === 'green' ? 'Green' : 'Blue'} Corridor activated from ${from} to ${to}`,
      user?.role || 'medical-officer',
      'TMCDashboard'
    );
  };

  const logSignalControl = (signalId: string, action: 'changed' | 'override') => {
    logAudit('Signal Control', 'Signal', signalId, `Signal ${action}: ${signalId}`, user?.role || 'medical-officer', 'TMCDashboard');
  };

  const logDeviceEvent = (deviceId: string, event: string, details: string) => {
    logAudit('Device Events', 'Device', deviceId, `${event}: ${details}`, user?.role || 'medical-officer', 'TMCDashboard');
  };

  const logUserActivity = (action: string, targetUserId: string) => {
    logAudit('User Activity', 'User', targetUserId, action, user?.role || 'medical-officer', 'MedicalOfficerContext');
  };

  return (
    <MedicalOfficerContext.Provider
      value={{
        hospitals,
        ambulances,
        drivers,
        auditLogs,
        trips,
        user,
        logAudit,
        recordLogin,
        recordLogout,
        updateHospital,
        updateAmbulance,
        updateDriver,
        removeDriver,
        logEmergencyActivation,
        logCorridorActivation,
        logSignalControl,
        logDeviceEvent,
        logUserActivity,
        refreshData: fetchBackendData,
        isDataLoaded,
      }}
    >
      {children}
    </MedicalOfficerContext.Provider>
  );
};

export const useMedicalOfficer = (): MOContextType => {
  const context = useContext(MedicalOfficerContext);
  if (!context) {
    throw new Error('useMedicalOfficer must be used within MedicalOfficerProvider');
  }
  return context;
};
