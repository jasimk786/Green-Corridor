import { lazy, Suspense } from "react";
import { Loader2 } from "lucide-react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import ProtectedRoute from "@/components/ProtectedRoute";
import { ErrorBoundary } from "@/components/ErrorBoundary";

// Public & Core Layout Components (eager for fast initial paint)
import Index from "./pages/Index";
import TopNav from "./components/TopNav";
import Login from "./pages/Login";
import DriverSignup from "./pages/DriverSignup";
import NotFound from "./pages/NotFound";
import { DashboardLayout } from "./components/layouts/DashboardLayout";
import { MedicalOfficerProvider } from "./contexts/MedicalOfficerContext";
import { ProgressBar } from "@/components/loading/ProgressBar";
import { LoadingProvider } from "@/contexts/LoadingContext";

// Lazy-loaded role dashboards & operational modules
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const TripLogs = lazy(() => import("./pages/TripLogs"));
const DriverDashboard = lazy(() => import("./pages/DriverDashboard"));
const LiveTracking = lazy(() => import("./pages/LiveTracking"));
const AdminDevices = lazy(() => import("./pages/AdminDevices"));

const AdminHospitals = lazy(() => import("./pages/admin/AdminHospitals"));
const AdminMedicalOfficers = lazy(() => import("./pages/admin/AdminMedicalOfficers"));
const AdminAmbulances = lazy(() => import("./pages/admin/AdminAmbulances"));
const AdminAuditLogsPage = lazy(() => import("./pages/admin/AdminAuditLogs"));
const AdminMonitoring = lazy(() => import("./pages/admin/AdminMonitoring"));
const AdminEmergencies = lazy(() => import("./pages/admin/AdminEmergencies"));
const AdminReports = lazy(() => import("./pages/admin/AdminReports"));
const AdminSettings = lazy(() => import("./pages/admin/AdminSettings"));
const AdminBackup = lazy(() => import("./pages/admin/AdminBackup"));
const AdminProblemStatements = lazy(() => import("./pages/admin/AdminProblemStatements"));
const TmcUsers = lazy(() => import("./pages/admin/TmcUsers"));
const AdminDrivers = lazy(() => import("./pages/admin/AdminDrivers"));

const TmcMap = lazy(() => import("./pages/tmc/TmcMap").then((m) => ({ default: m.TmcMap })));
const TmcJunctions = lazy(() => import("./pages/tmc/TmcJunctions"));
const TmcAmbulances = lazy(() => import("./pages/tmc/TmcAmbulances").then((m) => ({ default: m.TmcAmbulances })));
const TmcHospitals = lazy(() => import("./pages/tmc/TmcHospitals"));
const TmcDashboard = lazy(() => import("./pages/tmc/TmcDashboard").then((m) => ({ default: m.TmcDashboard })));
const TmcSignals = lazy(() => import("./pages/tmc/TmcPages").then((m) => ({ default: m.TmcSignals })));
const TmcCorridors = lazy(() => import("./pages/tmc/TmcPages").then((m) => ({ default: m.TmcCorridors })));
const TmcAlerts = lazy(() => import("./pages/tmc/TmcPages").then((m) => ({ default: m.TmcAlerts })));
const TmcReports = lazy(() => import("./pages/tmc/TmcPages").then((m) => ({ default: m.TmcReports })));
const TmcActivityLog = lazy(() => import("./pages/tmc/TmcPages").then((m) => ({ default: m.TmcActivityLog })));

const DriverHospitals = lazy(() => import("./pages/driver/DriverPages").then((m) => ({ default: m.DriverHospitals })));
const DriverEmergency = lazy(() => import("./pages/driver/DriverPages").then((m) => ({ default: m.DriverEmergency })));
const DriverTrip = lazy(() => import("./pages/driver/DriverPages").then((m) => ({ default: m.DriverTrip })));
const DriverHistory = lazy(() => import("./pages/driver/DriverPages").then((m) => ({ default: m.DriverHistory })));
const DriverNotifications = lazy(() => import("./pages/driver/DriverPages").then((m) => ({ default: m.DriverNotifications })));
const DriverProfilePage = lazy(() => import("./pages/driver/DriverProfilePage"));
const AmbulanceDriverMode = lazy(() => import("./pages/ambulance/AmbulanceDriverMode"));

const MODashboard = lazy(() => import("./pages/medical-officer/Dashboard").then((m) => ({ default: m.Dashboard })));
const HospitalDetails = lazy(() => import("./pages/medical-officer/HospitalDetails").then((m) => ({ default: m.HospitalDetails })));
const AmbulanceManagement = lazy(() => import("./pages/medical-officer/AmbulanceManagement").then((m) => ({ default: m.AmbulanceManagement })));
const DriverManagement = lazy(() => import("./pages/medical-officer/DriverManagement").then((m) => ({ default: m.DriverManagement })));
const MOAuditLogs = lazy(() => import("./pages/medical-officer/AuditLogs").then((m) => ({ default: m.AuditLogs })));
const MOLiveMap = lazy(() => import("./pages/medical-officer/LiveMap").then((m) => ({ default: m.LiveMap })));
const MOAlerts = lazy(() => import("./pages/medical-officer/Alerts").then((m) => ({ default: m.Alerts })));
const MOTripHistory = lazy(() => import("./pages/medical-officer/TripHistory").then((m) => ({ default: m.TripHistory })));

const RouteFallback = () => (
  <div className="flex min-h-[50vh] items-center justify-center">
    <Loader2 className="h-7 w-7 animate-spin text-primary" />
  </div>
);

const queryClient = new QueryClient();

const App = () => (
  <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <LoadingProvider>
          <TooltipProvider>
            <Toaster />
            <Sonner />
            <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
              <ProgressBar />
              <Suspense fallback={<RouteFallback />}>
                <Routes>
                  {/* Public Routes */}
                  <Route path="/" element={<><TopNav /><Index /></>} />
                  <Route path="/login" element={<><TopNav /><Login /></>} />
                  <Route path="/signup" element={<><TopNav /><DriverSignup /></>} />

                  {/* Medical Officer Routes */}
                  <Route path="/medical-officer/*" element={
                    <ProtectedRoute allowedRoles={['medical-officer']}>
                      <MedicalOfficerProvider>
                        <DashboardLayout role="medical-officer">
                          <Suspense fallback={<RouteFallback />}>
                            <Routes>
                              <Route path="/" element={<MODashboard />} />
                              <Route path="hospital" element={<HospitalDetails />} />
                              <Route path="ambulances" element={<AmbulanceManagement />} />
                              <Route path="drivers" element={<DriverManagement />} />
                              <Route path="map" element={<MOLiveMap />} />
                              <Route path="alerts" element={<MOAlerts />} />
                              <Route path="trips" element={<MOTripHistory />} />
                              <Route path="audit" element={<MOAuditLogs />} />
                              <Route path="*" element={<Navigate to="/medical-officer" replace />} />
                            </Routes>
                          </Suspense>
                        </DashboardLayout>
                      </MedicalOfficerProvider>
                    </ProtectedRoute>
                  } />

                  {/* TMC Routes */}
                  <Route path="/tmc" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcDashboard /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/tmc/map" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcMap /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/tmc/ambulances" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcAmbulances /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/tmc/hospitals" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcHospitals /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/tmc/medical-officers" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><AdminMedicalOfficers /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/tmc/junctions" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcJunctions /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/tmc/signals" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcSignals /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/tmc/corridors" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcCorridors /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/tmc/alerts" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcAlerts /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/tmc/reports" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcReports /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/tmc/activity-log" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcActivityLog /></DashboardLayout></ProtectedRoute>} />

                  {/* Driver Routes */}
                  <Route path="/driver" element={<ProtectedRoute allowedRoles={['driver']}><DashboardLayout role="driver"><DriverDashboard /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/driver/map" element={<Navigate to="/driver/hospitals" replace />} />
                  <Route path="/driver/hospitals" element={<ProtectedRoute allowedRoles={['driver']}><DashboardLayout role="driver"><DriverHospitals /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/driver/emergency" element={<ProtectedRoute allowedRoles={['driver']}><DashboardLayout role="driver"><DriverEmergency /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/driver/trip" element={<ProtectedRoute allowedRoles={['driver']}><DashboardLayout role="driver"><DriverTrip /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/driver/history" element={<ProtectedRoute allowedRoles={['driver']}><DashboardLayout role="driver"><DriverHistory /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/driver/notifications" element={<ProtectedRoute allowedRoles={['driver']}><DashboardLayout role="driver"><DriverNotifications /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/driver/profile" element={<ProtectedRoute allowedRoles={['driver']}><DashboardLayout role="driver"><DriverProfilePage /></DashboardLayout></ProtectedRoute>} />

                  {/* Dedicated Vehicle Tablet / Ambulance Driver Cockpit Mode */}
                  <Route path="/ambulance" element={<AmbulanceDriverMode />} />

                  {/* Admin Routes */}
                  <Route path="/admin" element={<ProtectedRoute allowedRoles={['admin']}><AdminDashboard /></ProtectedRoute>} />
                  <Route path="/admin/hospitals" element={<ProtectedRoute allowedRoles={['admin']}><DashboardLayout role="admin"><AdminHospitals /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/admin/medical-officers" element={<ProtectedRoute allowedRoles={['admin']}><DashboardLayout role="admin"><AdminMedicalOfficers /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/admin/ambulances" element={<ProtectedRoute allowedRoles={['admin']}><DashboardLayout role="admin"><AdminAmbulances /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/admin/drivers" element={<ProtectedRoute allowedRoles={['admin']}><DashboardLayout role="admin"><AdminDrivers /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/admin/tmc-users" element={<ProtectedRoute allowedRoles={['admin']}><DashboardLayout role="admin"><TmcUsers /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/admin/monitoring" element={<ProtectedRoute allowedRoles={['admin']}><DashboardLayout role="admin"><AdminMonitoring /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/admin/emergencies" element={<ProtectedRoute allowedRoles={['admin']}><DashboardLayout role="admin"><AdminEmergencies /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/admin/trips" element={<ProtectedRoute allowedRoles={['admin']}><TripLogs /></ProtectedRoute>} />
                  <Route path="/admin/reports" element={<ProtectedRoute allowedRoles={['admin']}><DashboardLayout role="admin"><AdminReports /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/admin/audit-logs" element={<ProtectedRoute allowedRoles={['admin']}><DashboardLayout role="admin"><AdminAuditLogsPage /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/admin/tracking" element={<ProtectedRoute allowedRoles={['admin']}><LiveTracking /></ProtectedRoute>} />
                  <Route path="/admin/devices" element={<ProtectedRoute allowedRoles={['admin']}><AdminDevices /></ProtectedRoute>} />
                  <Route path="/admin/problem-statements" element={<ProtectedRoute allowedRoles={['admin']}><DashboardLayout role="admin"><AdminProblemStatements /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/admin/backup" element={<ProtectedRoute allowedRoles={['admin']}><DashboardLayout role="admin"><AdminBackup /></DashboardLayout></ProtectedRoute>} />
                  <Route path="/admin/settings" element={<ProtectedRoute allowedRoles={['admin']}><DashboardLayout role="admin"><AdminSettings /></DashboardLayout></ProtectedRoute>} />

                  {/* Direct Problem Statements View for Students and Teams */}
                  <Route path="/problem-statements" element={<DashboardLayout role="admin"><AdminProblemStatements /></DashboardLayout>} />

                  {/* Catch-all */}
                  <Route path="*" element={<><TopNav /><NotFound /></>} />
                </Routes>
              </Suspense>
            </BrowserRouter>
          </TooltipProvider>
        </LoadingProvider>
      </AuthProvider>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
