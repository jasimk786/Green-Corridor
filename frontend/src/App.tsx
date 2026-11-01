import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import ProtectedRoute, { getDashboardPath } from "@/components/ProtectedRoute";

// Pages
import Index from "./pages/Index";
import TopNav from "./components/TopNav";
import Login from "./pages/Login";
import DriverSignup from "./pages/DriverSignup";
import AdminDashboard from "./pages/AdminDashboard";
import TripLogs from "./pages/TripLogs";
import DriverDashboard from "./pages/DriverDashboard";
import NotFound from "./pages/NotFound";
import { DashboardLayout } from "./components/layouts/DashboardLayout";
// Admin pages
import AdminHospitals from "./pages/admin/AdminHospitals";
import AdminMedicalOfficers from "./pages/admin/AdminMedicalOfficers";
import AdminAmbulances from "./pages/admin/AdminAmbulances";
import AdminAuditLogsPage from "./pages/admin/AdminAuditLogs";
import AdminMonitoring from "./pages/admin/AdminMonitoring";
import AdminEmergencies from "./pages/admin/AdminEmergencies";
import AdminReports from "./pages/admin/AdminReports";
import AdminSettings from "./pages/admin/AdminSettings";
import AdminProblemStatements from "./pages/admin/AdminProblemStatements";
// TMC pages
import { TmcMap } from "./pages/tmc/TmcMap";
import TmcJunctions from "./pages/tmc/TmcJunctions";
import { TmcAmbulances } from "./pages/tmc/TmcAmbulances";
import { TmcSignals, TmcCorridors, TmcAlerts, TmcReports, TmcActivityLog } from "./pages/tmc/TmcPages";
// Driver pages
import { DriverMap, DriverHospitals, DriverEmergency, DriverTrip, DriverHistory, DriverNotifications } from "./pages/driver/DriverPages";
import { MedicalOfficerProvider } from "./contexts/MedicalOfficerContext";
import { Dashboard as MODashboard } from "./pages/medical-officer/Dashboard";
import { HospitalDetails } from "./pages/medical-officer/HospitalDetails";
import { AmbulanceManagement } from "./pages/medical-officer/AmbulanceManagement";
import { DriverManagement } from "./pages/medical-officer/DriverManagement";
import { AuditLogs as MOAuditLogs } from "./pages/medical-officer/AuditLogs";
import { LiveMap as MOLiveMap } from "./pages/medical-officer/LiveMap";
import { Alerts as MOAlerts } from "./pages/medical-officer/Alerts";
import { TripHistory as MOTripHistory } from "./pages/medical-officer/TripHistory";
import TmcUsers from "./pages/admin/TmcUsers";
import TmcHospitals from "./pages/tmc/TmcHospitals";
import { TmcDashboard } from "./pages/tmc/TmcDashboard";
import AdminDrivers from "./pages/admin/AdminDrivers";
import LiveTracking from "./pages/LiveTracking";
import AdminDevices from "./pages/AdminDevices";

const queryClient = new QueryClient();

const HomeRoute = () => {
  const { isAuthenticated, isLoading, user } = useAuth();

  if (isLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4" role="status">
          <div aria-hidden="true" className="h-12 w-12 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-muted-foreground">Loading dashboard...</p>
        </div>
      </main>
    );
  }

  if (isAuthenticated && user) {
    const dashboardPath = getDashboardPath(user.role);
    if (dashboardPath !== "/") {
      return <Navigate to={dashboardPath} replace />;
    }
  }

  return <><TopNav /><Index /></>;
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <Routes>
            {/* Public Routes */}
            <Route path="/" element={<HomeRoute />} />
            <Route path="/login" element={<><TopNav /><Login /></>} />
            <Route path="/signup" element={<><TopNav /><DriverSignup /></>} />
            
            {/* Medical Officer Routes */}
            <Route path="/medical-officer/*" element={
              <ProtectedRoute allowedRoles={['medical-officer']}>
                <MedicalOfficerProvider>
                  <DashboardLayout role="medical-officer">
                    <Routes>
                      <Route path="/" element={<MODashboard />} />
                      <Route path="hospital" element={<HospitalDetails />} />
                      <Route path="ambulances" element={<AmbulanceManagement />} />
                      <Route path="drivers" element={<DriverManagement />} />
                      <Route path="map" element={<MOLiveMap />} />
                      <Route path="alerts" element={<MOAlerts />} />
                      <Route path="trips" element={<MOTripHistory />} />
                      <Route path="audit" element={<MOAuditLogs />} />
                    </Routes>
                  </DashboardLayout>
                </MedicalOfficerProvider>
              </ProtectedRoute>
            } />

            {/* TMC Routes */}
            <Route path="/tmc" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcDashboard /></DashboardLayout></ProtectedRoute>} />
            <Route path="/tmc/map" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcMap /></DashboardLayout></ProtectedRoute>} />
            <Route path="/tmc/ambulances" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcAmbulances /></DashboardLayout></ProtectedRoute>} />
            <Route path="/tmc/hospitals" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcHospitals /></DashboardLayout></ProtectedRoute>} />
            <Route path="/tmc/junctions" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcJunctions /></DashboardLayout></ProtectedRoute>} />
            <Route path="/tmc/signals" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcSignals /></DashboardLayout></ProtectedRoute>} />
            <Route path="/tmc/corridors" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcCorridors /></DashboardLayout></ProtectedRoute>} />
            <Route path="/tmc/alerts" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcAlerts /></DashboardLayout></ProtectedRoute>} />
            <Route path="/tmc/reports" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcReports /></DashboardLayout></ProtectedRoute>} />
            <Route path="/tmc/activity-log" element={<ProtectedRoute allowedRoles={['tmc']}><DashboardLayout role="tmc"><TmcActivityLog /></DashboardLayout></ProtectedRoute>} />

            {/* Driver Routes */}
            <Route path="/driver" element={<ProtectedRoute allowedRoles={['driver']}><DashboardLayout role="driver"><DriverDashboard /></DashboardLayout></ProtectedRoute>} />
            <Route path="/driver/map" element={<ProtectedRoute allowedRoles={['driver']}><DashboardLayout role="driver"><DriverMap /></DashboardLayout></ProtectedRoute>} />
            <Route path="/driver/hospitals" element={<ProtectedRoute allowedRoles={['driver']}><DashboardLayout role="driver"><DriverHospitals /></DashboardLayout></ProtectedRoute>} />
            <Route path="/driver/emergency" element={<ProtectedRoute allowedRoles={['driver']}><DashboardLayout role="driver"><DriverEmergency /></DashboardLayout></ProtectedRoute>} />
            <Route path="/driver/trip" element={<ProtectedRoute allowedRoles={['driver']}><DashboardLayout role="driver"><DriverTrip /></DashboardLayout></ProtectedRoute>} />
            <Route path="/driver/history" element={<ProtectedRoute allowedRoles={['driver']}><DashboardLayout role="driver"><DriverHistory /></DashboardLayout></ProtectedRoute>} />
            <Route path="/driver/notifications" element={<ProtectedRoute allowedRoles={['driver']}><DashboardLayout role="driver"><DriverNotifications /></DashboardLayout></ProtectedRoute>} />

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
            <Route path="/admin/settings" element={<ProtectedRoute allowedRoles={['admin']}><DashboardLayout role="admin"><AdminSettings /></DashboardLayout></ProtectedRoute>} />

            {/* Direct Problem Statements View for Students and Teams */}
            <Route path="/problem-statements" element={<DashboardLayout role="admin"><AdminProblemStatements /></DashboardLayout>} />

            {/* Catch-all */}
            <Route path="*" element={<><TopNav /><NotFound /></>} />
          </Routes>
        </BrowserRouter>
      </TooltipProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
