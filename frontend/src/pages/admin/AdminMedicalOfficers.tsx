/* eslint-disable react-hooks/exhaustive-deps */
import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  Phone,
  RefreshCw,
  Sparkles,
  Stethoscope,
  UserPlus,
} from 'lucide-react';
import { adminApi, adminExtApi } from '@/services/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';
import { IssuedCredentials } from '@/types';

interface MO {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  username?: string;
  role?: string;
  hospitalId?: string;
  hospitalName?: string;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface Hospital {
  id: string;
  _id?: string;
  name?: string;
  registrationNumber?: string;
  address?: string;
}

function generateRandomPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
  return Array.from({ length: 12 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

const AdminMedicalOfficers: React.FC = () => {
  const { toast } = useToast();
  const [officers, setOfficers] = useState<MO[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Form state
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [selectedHospitalId, setSelectedHospitalId] = useState('');
  const [manualHospitalName, setManualHospitalName] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formError, setFormError] = useState('');

  // Credentials dialog state
  const [issuedCreds, setIssuedCreds] = useState<IssuedCredentials | null>(null);

  const load = async () => {
    setIsLoading(true);
    try {
      const [officerData, hospitalData] = await Promise.all([
        adminExtApi.getMedicalOfficers(),
        adminExtApi.getHospitals(),
      ]);
      setOfficers(Array.isArray(officerData) ? (officerData as MO[]) : []);
      setHospitals(Array.isArray(hospitalData) ? (hospitalData as Hospital[]) : []);
    } catch (err: any) {
      toast({
        title: 'Error loading medical officers',
        description: err?.message || 'Failed to fetch medical officers from server.',
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const hospitalName = (hospitalId?: string, fallbackName?: string) => {
    if (fallbackName && fallbackName.trim().length > 0) return fallbackName;
    if (!hospitalId) return 'Unassigned';
    const found = hospitals.find((h) => h.id === hospitalId || h._id === hospitalId);
    return found?.name || hospitalId;
  };

  const handleOpenDialog = () => {
    setFormName('');
    setFormEmail('');
    setFormUsername('');
    setFormPhone('');
    setSelectedHospitalId(hospitals[0]?.id || hospitals[0]?._id || '');
    setManualHospitalName('');
    setFormPassword(generateRandomPassword());
    setFormError('');
    setIsDialogOpen(true);
  };

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast({ title: 'Copied to clipboard' });
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const trimmedName = formName.trim();
    const trimmedEmail = formEmail.trim().toLowerCase();
    const trimmedUsername = formUsername.trim();
    const trimmedPhone = formPhone.trim();

    if (!trimmedName) {
      setFormError('Doctor or Officer name is required.');
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setFormError('Please enter a valid email address.');
      return;
    }
    if (!trimmedUsername) {
      setFormError('Username is required for system login.');
      return;
    }

    // Client-side duplicate check
    const duplicate = officers.find(
      (o) =>
        (o.email && o.email.toLowerCase() === trimmedEmail) ||
        (o.username && o.username.toLowerCase() === trimmedUsername.toLowerCase())
    );
    if (duplicate) {
      setFormError(`A Medical Officer with this ${duplicate.email?.toLowerCase() === trimmedEmail ? 'email' : 'username'} already exists.`);
      return;
    }

    const matchedHosp = hospitals.find((h) => h.id === selectedHospitalId || h._id === selectedHospitalId);
    const resolvedHospName = matchedHosp?.name || manualHospitalName.trim() || undefined;

    setIsSubmitting(true);
    try {
      const payload = {
        name: trimmedName,
        email: trimmedEmail,
        username: trimmedUsername,
        phone: trimmedPhone || undefined,
        hospitalId: selectedHospitalId === 'other' ? undefined : selectedHospitalId,
        hospitalName: resolvedHospName,
        password: formPassword.trim() || undefined,
        sendTo: trimmedEmail,
      };

      const result = await adminApi.createMedicalOfficer(payload);

      toast({
        title: 'Medical Officer Added',
        description: `${trimmedName} registered successfully!`,
      });

      // Show issued credentials
      setIssuedCreds(result);
      setIsDialogOpen(false);

      // Refresh list immediately
      await load();
    } catch (err: any) {
      const detail =
        err?.response?.data?.detail ||
        err?.message ||
        'Failed to add Medical Officer. Check server connection.';
      setFormError(detail);
      toast({
        title: 'Failed to Add Medical Officer',
        description: detail,
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Medical Officers</h1>
          <p className="text-sm text-muted-foreground">
            Manage hospital trauma officers, credential distribution, and emergency dispatch links
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button size="sm" onClick={handleOpenDialog} className="bg-blue-600 hover:bg-blue-700 text-white shadow-sm">
            <UserPlus className="h-4 w-4 mr-2" />
            Add Medical Officer
          </Button>
        </div>
      </div>

      {/* Success Credentials Banner / Modal */}
      {issuedCreds && (
        <Card className="border-green-200 bg-green-50/70 dark:bg-green-950/20 dark:border-green-800 animate-in fade-in slide-in-from-top-2 duration-300">
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-green-100 dark:bg-green-900/50 rounded-full text-green-600 dark:text-green-400">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-green-900 dark:text-green-200">
                    Medical Officer Created Successfully
                  </h3>
                  <p className="text-xs text-green-700 dark:text-green-400 mt-0.5">
                    Save these login credentials now. They can be used to log in at the System Portal.
                  </p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setIssuedCreds(null)}
                className="text-green-800 dark:text-green-300 hover:bg-green-100"
              >
                Dismiss
              </Button>
            </div>

            {issuedCreds.emailSent ? (
              <div className="mt-3 flex items-center gap-2 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-100/70 dark:bg-emerald-950/40 p-2.5 rounded-lg border border-emerald-300 dark:border-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>Credentials email successfully dispatched to <strong>{issuedCreds.emailSentTo || issuedCreds.email}</strong>.</span>
              </div>
            ) : (
              <div className="mt-3 flex items-center gap-2 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 p-2.5 rounded-lg border border-amber-200 dark:border-amber-900/40">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                <span>Email not dispatched. Please copy and deliver credentials manually.</span>
              </div>
            )}

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white dark:bg-slate-900 p-3 rounded-lg border border-green-200 dark:border-green-900 text-sm">
              <div>
                <span className="text-xs text-muted-foreground block">Username</span>
                <span className="font-mono font-semibold">{issuedCreds.username}</span>
              </div>
              <div>
                <span className="text-xs text-muted-foreground block">Temporary Password</span>
                <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                  {issuedCreds.temporaryPassword || '—'}
                </span>
              </div>
              <div>
                <span className="text-xs text-muted-foreground block">Hospital</span>
                <span className="font-medium truncate block">{issuedCreds.hospitalName || 'Assigned'}</span>
              </div>
            </div>

            <div className="mt-3 flex justify-end gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  handleCopy(
                    `Medical Officer Login:\nUsername: ${issuedCreds.username}\nPassword: ${issuedCreds.temporaryPassword}\nHospital: ${issuedCreds.hospitalName || 'General'}\nURL: ${window.location.origin}/login`,
                    'credentials'
                  )
                }
              >
                {copiedKey === 'credentials' ? (
                  <>
                    <Check className="h-4 w-4 mr-1 text-green-600" /> Copied!
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4 mr-1" /> Copy All Credentials
                  </>
                )}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Main Medical Officers Table */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <Stethoscope className="h-5 w-5 text-blue-500" />
            {isLoading ? 'Loading medical officers...' : `${officers.length} Active Medical Officer${officers.length !== 1 ? 's' : ''}`}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {officers.length === 0 && !isLoading ? (
            <div className="py-12 text-center space-y-3">
              <Stethoscope className="h-10 w-10 text-muted-foreground mx-auto stroke-1" />
              <p className="text-sm text-muted-foreground">No medical officers registered yet.</p>
              <Button size="sm" onClick={handleOpenDialog} variant="outline">
                <UserPlus className="h-4 w-4 mr-2" /> Add the First Medical Officer
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto responsive-table-scroll">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Officer Name</TableHead>
                    <TableHead>Username</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>Hospital</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Created</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {officers.map((mo) => (
                    <TableRow key={mo.id}>
                      <TableCell>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{mo.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">{mo.id}</div>
                      </TableCell>
                      <TableCell>
                        <span className="font-mono text-sm bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">
                          {mo.username || '—'}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5 text-sm text-slate-700 dark:text-slate-300">
                          <Mail className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                          <span className="truncate max-w-[180px]">{mo.email || '—'}</span>
                        </div>
                        {mo.phone && (
                          <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Phone className="h-3 w-3 shrink-0" />
                            <span>{mo.phone}</span>
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="font-medium text-sm text-slate-800 dark:text-slate-200">
                          {hospitalName(mo.hospitalId, mo.hospitalName)}
                        </div>
                        {mo.hospitalId && (
                          <div className="font-mono text-[11px] text-muted-foreground">{mo.hospitalId}</div>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="font-normal text-xs">
                          {mo.role || 'Medical Officer'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          className={
                            mo.status === 'ACTIVE'
                              ? 'bg-emerald-500 hover:bg-emerald-600 text-white'
                              : 'bg-amber-500 hover:bg-amber-600 text-white'
                          }
                        >
                          {mo.status || 'Active'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {mo.createdAt ? new Date(mo.createdAt).toLocaleDateString() : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Add Medical Officer Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Stethoscope className="h-5 w-5 text-blue-600" />
              Add New Medical Officer
            </DialogTitle>
            <DialogDescription>
              Create credentials for a hospital emergency intake officer. They can approve drivers and monitor green corridor patient arrivals.
            </DialogDescription>
          </DialogHeader>

          {formError && (
            <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-md flex items-start gap-2 text-sm text-red-600 dark:text-red-400">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="mo-name" className="text-xs font-semibold">
                  Full Name <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="mo-name"
                  placeholder="e.g. Dr. Sarah Rao"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  disabled={isSubmitting}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mo-username" className="text-xs font-semibold">
                  Username <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="mo-username"
                  placeholder="e.g. dr.sarah"
                  value={formUsername}
                  onChange={(e) => setFormUsername(e.target.value.replace(/\s+/g, '').toLowerCase())}
                  disabled={isSubmitting}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="mo-email" className="text-xs font-semibold">
                  Email Address <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="mo-email"
                  type="email"
                  placeholder="doctor@hospital.com"
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  disabled={isSubmitting}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mo-phone" className="text-xs font-semibold">
                  Phone / Mobile
                </Label>
                <Input
                  id="mo-phone"
                  placeholder="+91 98765 43210"
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  disabled={isSubmitting}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">
                Assigned Hospital <span className="text-red-500">*</span>
              </Label>
              <Select
                value={selectedHospitalId}
                onValueChange={(val) => {
                  setSelectedHospitalId(val);
                }}
                disabled={isSubmitting}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select hospital..." />
                </SelectTrigger>
                <SelectContent>
                  {hospitals.map((h) => (
                    <SelectItem key={h.id || h._id} value={h.id || h._id || 'unknown'}>
                      {h.name || 'Hospital'} {h.registrationNumber ? `(${h.registrationNumber})` : ''}
                    </SelectItem>
                  ))}
                  <SelectItem value="other">+ Enter Manual Hospital Name</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {selectedHospitalId === 'other' && (
              <div className="space-y-1.5 animate-in fade-in duration-200">
                <Label htmlFor="mo-manual-hospital" className="text-xs font-semibold">
                  Hospital Name
                </Label>
                <Input
                  id="mo-manual-hospital"
                  placeholder="e.g. Apollo Speciality Hospital"
                  value={manualHospitalName}
                  onChange={(e) => setManualHospitalName(e.target.value)}
                  disabled={isSubmitting}
                  required
                />
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="mo-password" className="text-xs font-semibold">
                  Temporary Password
                </Label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 text-xs text-blue-600 px-1"
                  onClick={() => setFormPassword(generateRandomPassword())}
                >
                  <Sparkles className="h-3 w-3 mr-1" /> Generate New
                </Button>
              </div>
              <div className="relative">
                <Input
                  id="mo-password"
                  type={showPassword ? 'text' : 'password'}
                  value={formPassword}
                  onChange={(e) => setFormPassword(e.target.value)}
                  disabled={isSubmitting}
                  className="pr-10 font-mono text-sm"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7 p-0"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting} className="bg-blue-600 hover:bg-blue-700 text-white">
                {isSubmitting ? (
                  <>
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> Saving...
                  </>
                ) : (
                  <>
                    <KeyRound className="h-4 w-4 mr-2" /> Create Medical Officer
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminMedicalOfficers;
