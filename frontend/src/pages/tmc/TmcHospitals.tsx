/* eslint-disable react-hooks/exhaustive-deps */
import React, { useEffect, useState } from 'react';
import { CheckCircle, Copy, Eye, EyeOff, KeyRound, RefreshCw, XCircle } from 'lucide-react';
import { onboardingApi } from '@/services/api';
import { HospitalRegistration, IssuedCredentials, TmcUser } from '@/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/contexts/AuthContext';

const TmcHospitals: React.FC = () => {
  const { user } = useAuth();
  const [hospitals, setHospitals] = useState<HospitalRegistration[]>([]);
  const [verifiedHospitals, setVerifiedHospitals] = useState<HospitalRegistration[]>([]);
  const [medicalOfficers, setMedicalOfficers] = useState<TmcUser[]>([]);
  const [selectedHospital, setSelectedHospital] = useState<HospitalRegistration | null>(null);
  const [manualHospital, setManualHospital] = useState('');
  const [credentials, setCredentials] = useState<IssuedCredentials | null>(null);
  const [form, setForm] = useState({ name: '', email: '', username: '', password: '', sendTo: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isWorking, setIsWorking] = useState(false);

  const loadHospitals = async () => {
    setIsLoading(true);
    try {
      setHospitals(await onboardingApi.getPendingHospitals());
      setVerifiedHospitals(await onboardingApi.getVerifiedHospitals());
      if (user?.role === 'tmc-supervisor') setMedicalOfficers(await onboardingApi.getMedicalOfficers());
    } catch (requestError) {
      const response = requestError as { response?: { data?: { detail?: string } }; message?: string };
      setError(response.response?.data?.detail || response.message || 'Unable to load hospital registrations.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { void loadHospitals(); }, [user?.role]);

  const verify = async (hospitalId: string, approved: boolean) => {
    setError('');
    setIsWorking(true);
    try {
      await onboardingApi.verifyHospital(hospitalId, approved);
      await loadHospitals();
      if (approved) setSelectedHospital(verifiedHospitals.find((hospital) => hospital.id === hospitalId) || null);
    } catch (requestError) {
      const response = requestError as { response?: { data?: { detail?: string } }; message?: string };
      setError(response.response?.data?.detail || response.message || 'Unable to update the hospital registration.');
    } finally {
      setIsWorking(false);
    }
  };

  const createMedicalOfficer = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedHospital && manualHospital.trim().length < 2) return;
    setError('');
    setIsWorking(true);
    try {
      setCredentials(await onboardingApi.createMedicalOfficer({
        ...form,
        hospitalId: selectedHospital?.id,
        hospitalName: manualHospital.trim() || undefined,
      }));
      setMedicalOfficers(await onboardingApi.getMedicalOfficers());
      setForm({ name: '', email: '', username: '', password: '', sendTo: '' });
    } catch (requestError) {
      const response = requestError as { response?: { data?: { detail?: string } }; message?: string };
      setError(response.response?.data?.detail || response.message || 'Unable to create medical-officer credentials.');
    } finally {
      setIsWorking(false);
    }
  };

  const resetMedicalOfficerPassword = async (medicalOfficer: TmcUser) => {
    if (!window.confirm(`Generate a new password for ${medicalOfficer.username}? The current password will stop working.`)) return;
    setError('');
    setIsWorking(true);
    try {
      setCredentials(await onboardingApi.resetMedicalOfficerPassword(medicalOfficer.id));
    } catch (requestError) {
      const response = requestError as { response?: { data?: { detail?: string } }; message?: string };
      setError(response.response?.data?.detail || response.message || 'Unable to reset the medical-officer password.');
    } finally {
      setIsWorking(false);
    }
  };

  const removeMedicalOfficer = async (medicalOfficer: TmcUser) => {
    const reason = window.prompt(`Why are you removing ${medicalOfficer.username}?`);
    if (reason === null) return;
    if (reason.trim().length < 3) {
      setError('Removal reason must be at least 3 characters.');
      return;
    }
    setError('');
    setIsWorking(true);
    try {
      await onboardingApi.removeMedicalOfficer(medicalOfficer.id, reason.trim());
      setMedicalOfficers((current) => current.map((item) => item.id === medicalOfficer.id ? { ...item, status: 'REMOVED' } : item));
    } catch (requestError) {
      const response = requestError as { response?: { data?: { detail?: string } }; message?: string };
      setError(response.response?.data?.detail || response.message || 'Unable to remove the medical-officer account.');
    } finally {
      setIsWorking(false);
    }
  };

  const copyCredentials = async () => {
    if (credentials) await navigator.clipboard.writeText(`Username: ${credentials.username}\nPassword: ${credentials.temporaryPassword}`);
  };
  const pendingHospitals = hospitals.filter((hospital) => hospital.status === 'PENDING_TMC');

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold">Hospital Registrations</h1><p className="text-muted-foreground">Review hospitals and manage medical-officer credentials.</p></div>
      {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      <Card>
        <CardHeader><CardTitle>Pending hospitals</CardTitle><CardDescription>{isLoading ? 'Loading registrations...' : `${pendingHospitals.length} registration(s) awaiting review.`}</CardDescription></CardHeader>
        <CardContent>{pendingHospitals.length === 0 && !isLoading ? <p className="text-sm text-muted-foreground">No pending hospital registrations.</p> : <div className="space-y-3">{pendingHospitals.map((hospital) => <div key={hospital.id} className="flex items-center justify-between rounded-md border p-4"><div><p className="font-medium">{hospital.name}</p><p className="text-sm text-muted-foreground">{hospital.email} · {hospital.registrationNumber}</p></div><div className="flex gap-2"><Button disabled={isWorking} onClick={() => void verify(hospital.id, true)}><CheckCircle className="mr-2 h-4 w-4" />Verify</Button><Button disabled={isWorking} variant="destructive" onClick={() => void verify(hospital.id, false)}><XCircle className="mr-2 h-4 w-4" />Reject</Button></div></div>)}</div>}</CardContent>
      </Card>
      <Card className="mx-auto max-w-2xl">
        <CardHeader><CardTitle>Provide medical-officer credentials</CardTitle><CardDescription>Select a verified hospital or enter one manually.</CardDescription></CardHeader>
        <CardContent>{user?.role !== 'tmc-supervisor' ? <p className="text-sm text-muted-foreground">Only a TMC supervisor can issue credentials.</p> : <form onSubmit={createMedicalOfficer} className="space-y-4">
          <div className="space-y-2"><Label htmlFor="hospital-select">Hospital assignment</Label><select id="hospital-select" className="flex h-10 w-full rounded-md border bg-background px-3 py-2 text-sm" value={selectedHospital?.id || (manualHospital ? '__manual__' : '')} onChange={(event) => { setSelectedHospital(verifiedHospitals.find((hospital) => hospital.id === event.target.value) || null); if (event.target.value !== '__manual__') setManualHospital(''); }}><option value="">Select a verified hospital</option>{verifiedHospitals.map((hospital) => <option key={hospital.id} value={hospital.id}>{hospital.name}</option>)}<option value="__manual__">Hospital not listed — enter manually</option></select></div>
          {!selectedHospital && <div className="space-y-2"><Label htmlFor="manual-hospital">Hospital name</Label><Input id="manual-hospital" value={manualHospital} onChange={(event) => setManualHospital(event.target.value)} minLength={2} required /></div>}
          <div className="space-y-2"><Label htmlFor="mo-name">Medical officer name</Label><Input id="mo-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></div>
          <div className="space-y-2"><Label htmlFor="mo-email">Email</Label><Input id="mo-email" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required /></div>
          <div className="space-y-2"><Label htmlFor="mo-username">Username</Label><Input id="mo-username" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} required /></div>
          <div className="space-y-2"><Label htmlFor="mo-password">Password (optional)</Label><div className="flex gap-2"><div className="relative flex-1"><Input id="mo-password" type={showPassword ? 'text' : 'password'} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} placeholder="Leave blank to auto-generate" /></div><Button type="button" variant="outline" onClick={() => { setForm({ ...form, password: Math.random().toString(36).slice(-12) }); setShowPassword(true); }}><RefreshCw className="h-4 w-4" /></Button><Button type="button" variant="ghost" onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff /> : <Eye />}</Button></div></div>
          <div className="space-y-2"><Label htmlFor="mo-sendto">Credential recipient (optional)</Label><Input id="mo-sendto" type="email" value={form.sendTo} onChange={(event) => setForm({ ...form, sendTo: event.target.value })} /></div>
          <Button type="submit" disabled={isWorking || (!selectedHospital && manualHospital.trim().length < 2)}>Create medical-officer account</Button>
        </form>}</CardContent>
      </Card>
      {credentials && <Card className="mx-auto max-w-2xl border-success"><CardHeader><CardTitle><KeyRound className="mr-2 inline h-5 w-5" />Credentials ready</CardTitle></CardHeader><CardContent className="space-y-3"><div className="rounded-md bg-muted p-4 font-mono text-sm"><p>Username: {credentials.username}</p><p>Password: {credentials.temporaryPassword}</p></div><Button variant="outline" onClick={() => void copyCredentials()}><Copy className="mr-2 h-4 w-4" />Copy credentials</Button></CardContent></Card>}
      {user?.role === 'tmc-supervisor' && <Card><CardHeader><CardTitle>Medical-officer accounts</CardTitle><CardDescription>Reset passwords or remove accounts. Removed accounts can be registered again.</CardDescription></CardHeader><CardContent><div className="space-y-2">{medicalOfficers.map((medicalOfficer) => <div key={medicalOfficer.id} className="flex items-center justify-between rounded-md border p-3"><div><p className="font-medium">{medicalOfficer.name}</p><p className="text-sm text-muted-foreground">{medicalOfficer.username} · {medicalOfficer.email}</p><p className="text-xs text-muted-foreground">{medicalOfficer.status || 'ACTIVE'}</p></div><div className="flex gap-2"><Button type="button" size="sm" variant="outline" disabled={isWorking || medicalOfficer.status === 'REMOVED'} onClick={() => void resetMedicalOfficerPassword(medicalOfficer)}>Reset password</Button><Button type="button" size="sm" variant="destructive" disabled={isWorking || medicalOfficer.status === 'REMOVED'} onClick={() => void removeMedicalOfficer(medicalOfficer)}>Remove</Button></div></div>)}</div></CardContent></Card>}
    </div>
  );
};

export default TmcHospitals;
