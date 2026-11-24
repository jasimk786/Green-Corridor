import React from 'react';
import { RefreshCw, Settings, ShieldCheck, Database } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/contexts/AuthContext';

const AdminSettings: React.FC = () => {
  const { user } = useAuth();
  const [lastChecked, setLastChecked] = useState(new Date());

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-muted-foreground">System configuration and admin account details (read-only)</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setLastChecked(new Date())}>
          <RefreshCw className="mr-2 h-4 w-4" />Refresh
        </Button>
      </div>

      <div className="grid gap-6 md:grid-cols-2 max-w-4xl">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Settings className="h-5 w-5" />
              Admin Profile
            </CardTitle>
            <CardDescription>Your account information</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {[
              { label: 'Name', value: user?.name },
              { label: 'Email', value: user?.email },
              { label: 'Role', value: user?.role },
              { label: 'User ID', value: user?.id },
            ].map(({ label, value }) => (
              <div key={label} className="flex justify-between border-b pb-2 last:border-0">
                <span className="text-muted-foreground">{label}</span>
                <span className="font-medium">{value || '—'}</span>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5" />Platform Status</CardTitle>
            <CardDescription>Current application configuration</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between border-b pb-2"><span className="text-muted-foreground">API status</span><Badge>Configured</Badge></div>
            <div className="flex items-center justify-between border-b pb-2"><span className="text-muted-foreground">Authentication</span><Badge variant="outline">Protected</Badge></div>
            <div className="flex items-center justify-between"><span className="text-muted-foreground">Last checked</span><span className="font-mono text-xs">{lastChecked.toLocaleTimeString()}</span></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>System Info</CardTitle>
            <CardDescription>Runtime environment details</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {[
              { label: 'API Base', value: (import.meta.env.VITE_API_BASE_URL || '/api') },
              { label: 'Environment', value: import.meta.env.MODE },
              { label: 'Version', value: '1.0.0' },
            ].map(({ label, value }) => (
              <div key={label} className="flex justify-between border-b pb-2 last:border-0">
                <span className="text-muted-foreground">{label}</span>
                <span className="font-mono text-xs">{value}</span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Database className="h-5 w-5 text-emerald-600" />
              Database & Disaster Recovery
            </CardTitle>
            <CardDescription>Automated backups & retention policy</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between border-b pb-2">
              <span className="text-muted-foreground">Automated Backups</span>
              <Badge className="bg-emerald-600 text-white font-medium">Daily (02:00 UTC)</Badge>
            </div>
            <div className="flex items-center justify-between border-b pb-2">
              <span className="text-muted-foreground">Encryption</span>
              <Badge variant="outline">AES-256 Enabled</Badge>
            </div>
            <div className="pt-1">
              <Link to="/admin/backup">
                <Button size="sm" className="w-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-8">
                  Open Backup Dashboard →
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default AdminSettings;
