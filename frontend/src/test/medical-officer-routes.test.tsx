import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import React, { Suspense } from 'react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { Alerts } from '@/pages/medical-officer/Alerts';
import { TripHistory } from '@/pages/medical-officer/TripHistory';
import { AuditLogs } from '@/pages/medical-officer/AuditLogs';
import { MedicalOfficerProvider } from '@/contexts/MedicalOfficerContext';
import api from '@/services/api';

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'mo-1',
      name: 'Dr. Sarah Rao',
      email: 'doctor@greencorridor.com',
      role: 'medical-officer',
      hospitalId: '6a95b172c148ba373b7a44f2',
    },
    isAuthenticated: true,
    isLoading: false,
    logout: vi.fn(),
  }),
}));

vi.mock('@/services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
  },
}));

vi.mock('@/services/realtimeService', () => ({
  realtimeService: {
    connect: vi.fn(),
    subscribe: vi.fn(() => () => {}),
    unsubscribe: vi.fn(),
    isConnected: vi.fn(() => false),
  },
}));

describe('Medical Officer Sub-pages Rendering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (api.get as any).mockImplementation((url: string) => {
      if (url === '/medical-officer/trip-logs') {
        return Promise.resolve({
          data: [
            {
              id: '6ae4d444a801e53bfa86281f',
              hospitalId: '6a95b172c148ba373b7a44f2',
              hospitalName: 'Mission Hospital',
              route: { distanceKm: '3.2', etaMin: '6.5' },
              ambulanceNumber: 'KA-09-EM-108',
              driverName: 'Ramesh Kumar',
              status: 'COMPLETED',
              startedAt: '2026-10-30T17:30:44.281000',
              completedAt: '2026-10-30T17:30:44.448000',
              emergencyActive: false,
            },
          ],
        });
      }
      if (url === '/medical-officer/audit-logs') {
        return Promise.resolve({
          data: [
            {
              id: '6b0669f2546980c308858866',
              action: null,
              reason: { detail: 'nested' },
              timestamp: '2026-11-25T04:54:10.417000',
            },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });
  });

  it('renders Alerts page via nested /medical-officer/* route even with partial audit log records', async () => {
    render(
      <MemoryRouter initialEntries={['/medical-officer/alerts']}>
        <MedicalOfficerProvider>
          <Suspense fallback={<div>Loading...</div>}>
            <Routes>
              <Route
                path="/medical-officer/*"
                element={
                  <Routes>
                    <Route path="alerts" element={<Alerts />} />
                    <Route path="trips" element={<TripHistory />} />
                    <Route path="audit" element={<AuditLogs />} />
                  </Routes>
                }
              />
            </Routes>
          </Suspense>
        </MedicalOfficerProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Alert Center')).toBeInTheDocument();
    });
  });

  it('renders TripHistory page via nested /medical-officer/* route', async () => {
    render(
      <MemoryRouter initialEntries={['/medical-officer/trips']}>
        <MedicalOfficerProvider>
          <Routes>
            <Route
              path="/medical-officer/*"
              element={
                <Routes>
                  <Route path="alerts" element={<Alerts />} />
                  <Route path="trips" element={<TripHistory />} />
                  <Route path="audit" element={<AuditLogs />} />
                </Routes>
              }
            />
          </Routes>
        </MedicalOfficerProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Trip History')).toBeInTheDocument();
    });
  });

  it('renders AuditLogs page via nested /medical-officer/* route', async () => {
    render(
      <MemoryRouter initialEntries={['/medical-officer/audit']}>
        <MedicalOfficerProvider>
          <Routes>
            <Route
              path="/medical-officer/*"
              element={
                <Routes>
                  <Route path="alerts" element={<Alerts />} />
                  <Route path="trips" element={<TripHistory />} />
                  <Route path="audit" element={<AuditLogs />} />
                </Routes>
              }
            />
          </Routes>
        </MedicalOfficerProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Audit Logs')).toBeInTheDocument();
    });
  });
});
