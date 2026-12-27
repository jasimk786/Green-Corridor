import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Activity, Truck, Users, AlertTriangle, CheckCircle } from 'lucide-react';
import { useMedicalOfficer } from '@/contexts/MedicalOfficerContext';
import { useAuth } from '@/contexts/AuthContext';

export const Dashboard = () => {
  const { hospitals, ambulances, drivers, auditLogs } = useMedicalOfficer();
  const { user } = useAuth();

  const activeAmbulances = ambulances.filter(a => a.status === 'On Trip' || a.status === 'Emergency').length;
  const criticalEmergencies = ambulances.filter(a => a.status === 'Emergency').length;
  const mainHospital = hospitals[0] ?? { name: "No hospital assigned", status: "N/A" };

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Medical Officer Dashboard</h1>
          <p className="text-slate-500 dark:text-slate-400 mt-1">Welcome back, {user?.name || 'Officer'}</p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card className="border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-md transition-shadow">
          <CardContent className="flex items-center gap-4 p-6">
            <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 ring-1 ring-inset ring-blue-500/20">
              <Activity className="h-6 w-6" />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Hospital Status</p>
              <div className="flex items-baseline gap-2">
                <p className="text-2xl font-bold text-slate-900 dark:text-slate-100">{mainHospital.status || 'N/A'}</p>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[150px]">{mainHospital.name}</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-md transition-shadow">
          <CardContent className="flex items-center gap-4 p-6">
            <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400 ring-1 ring-inset ring-indigo-500/20">
              <Truck className="h-6 w-6" />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Ambulances</p>
              <p className="text-3xl font-bold text-slate-900 dark:text-slate-100">{ambulances.length}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{activeAmbulances} currently active</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-md transition-shadow">
          <CardContent className="flex items-center gap-4 p-6">
            <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400 ring-1 ring-inset ring-purple-500/20">
              <Users className="h-6 w-6" />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Drivers</p>
              <p className="text-3xl font-bold text-slate-900 dark:text-slate-100">{drivers.length}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{drivers.filter(d => d.status === 'Active').length} active</p>
            </div>
          </CardContent>
        </Card>

        <Card className={`border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-md transition-shadow ${criticalEmergencies > 0 ? "border-red-200 dark:border-red-900/50 bg-red-50/50 dark:bg-red-950/20" : ""}`}>
          <CardContent className="flex items-center gap-4 p-6">
            <div className={`p-3 rounded-xl ring-1 ring-inset ${criticalEmergencies > 0 ? 'bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-400 ring-red-500/30' : 'bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 ring-slate-200 dark:ring-slate-800'}`}>
              <AlertTriangle className="h-6 w-6" />
            </div>
            <div>
              <p className={`text-sm font-medium ${criticalEmergencies > 0 ? 'text-red-700 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}`}>Critical Emergencies</p>
              <p className={`text-3xl font-bold ${criticalEmergencies > 0 ? 'text-red-700 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'}`}>{criticalEmergencies}</p>
              <p className={`text-xs mt-0.5 ${criticalEmergencies > 0 ? 'text-red-600/80 dark:text-red-400/80' : 'text-slate-500 dark:text-slate-400'}`}>Incoming high-priority cases</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
          <CardHeader className="border-b border-slate-100 dark:border-slate-800/50 pb-4">
            <CardTitle className="text-lg font-semibold text-slate-800 dark:text-slate-200">MO Profile Summary</CardTitle>
          </CardHeader>
          <CardContent className="pt-6">
            <div className="grid grid-cols-2 gap-y-6 gap-x-4 text-sm">
              <div className="space-y-1">
                <p className="font-medium text-slate-500 dark:text-slate-400 text-xs uppercase tracking-wider">MO ID</p>
                <p className="font-medium text-slate-900 dark:text-slate-100">{user?.id}</p>
              </div>
              <div className="space-y-1">
                <p className="font-medium text-slate-500 dark:text-slate-400 text-xs uppercase tracking-wider">Name</p>
                <p className="font-medium text-slate-900 dark:text-slate-100">{user?.name}</p>
              </div>
              <div className="space-y-1">
                <p className="font-medium text-slate-500 dark:text-slate-400 text-xs uppercase tracking-wider">Designation</p>
                <p className="font-medium text-slate-900 dark:text-slate-100">Chief Medical Officer</p>
              </div>
              <div className="space-y-1">
                <p className="font-medium text-slate-500 dark:text-slate-400 text-xs uppercase tracking-wider">Email</p>
                <p className="font-medium text-slate-900 dark:text-slate-100">{user?.email}</p>
              </div>
              <div className="col-span-2 space-y-1 bg-slate-50 dark:bg-slate-900/50 p-4 rounded-lg border border-slate-100 dark:border-slate-800/50">
                <p className="font-medium text-slate-500 dark:text-slate-400 text-xs uppercase tracking-wider">Assigned Hospital</p>
                <p className="font-bold text-slate-900 dark:text-slate-100">{mainHospital.name || 'Not assigned'}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
          <CardHeader className="border-b border-slate-100 dark:border-slate-800/50 pb-4">
            <CardTitle className="text-lg font-semibold text-slate-800 dark:text-slate-200">Recent Activity</CardTitle>
          </CardHeader>
          <CardContent className="pt-6">
            <div className="flex flex-col space-y-5">
              {auditLogs.slice(0, 4).map((log, index) => (
                <React.Fragment key={log.id}>
                  <div className="flex items-start gap-4">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 dark:bg-blue-900/30 ring-4 ring-white dark:ring-slate-950">
                      {log.action.includes('Completed') ? (
                        <CheckCircle className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Activity className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                      )}
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{log.action}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{new Date(log.timestamp).toLocaleString()}</p>
                    </div>
                  </div>
                  {index < Math.min(3, auditLogs.length - 1) && (
                    <div className="relative pl-5 before:absolute before:inset-y-0 before:left-[-19px] before:w-px before:bg-slate-200 dark:before:bg-slate-800 before:ml-[39px]"></div>
                  )}
                </React.Fragment>
              ))}
              {auditLogs.length === 0 && (
                <p className="text-sm text-slate-500 italic text-center py-4">No recent activity.</p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

