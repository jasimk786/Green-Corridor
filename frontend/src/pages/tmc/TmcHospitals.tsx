/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useState } from 'react';
import { AlertCircle, Building2, CheckCircle, CheckCircle2, Copy, Eye, EyeOff, KeyRound, Mail, RefreshCw, Sparkles, Stethoscope, UserPlus, XCircle } from 'lucide-react';
import { onboardingApi } from '@/services/api';
import { HospitalRegistration, IssuedCredentials, TmcUser } from '@/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';

function generateRandomPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
  return Array.from({ length: 12 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

const TmcHospitals: React.FC = () => {
  const { user } = useAuth();
  const { toast } = useToast();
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
  const [removingOfficer, setRemovingOfficer] = useState<TmcUser | null>(null);
  const [removalReason, setRemovalReason] = useState('');
  const [isRemoving, setIsRemoving] = useState(false);

  // Check if current user has supervisor or admin privileges
  const isSupervisor =
    user?.role === 'tmc-supervisor' ||
    String(user?.role) === 'tmc_supervisor' ||
    user?.role === 'admin' ||
    (user?.role === 'tmc' && (user as any)?.tmcRole !== 'operator');

  const extractErrorMessage = (err: any): string => {
    const detail = err?.response?.data?.detail;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail)) {
      return detail.map((d: any) => `${d.loc ? d.loc.slice(-1) + ': ' : ''}${d.msg || JSON.stringify(d)}`).join(', ');
    }
    return err?.message || 'Unable to complete the requested operation.';
  };

  const loadHospitals = async () => {
    setIsLoading(true);
    try {
      const [pending, verified, officers] = await Promise.allSettled([
        onboardingApi.getPendingHospitals(),
        onboardingApi.getVerifiedHospitals(),
        onboardingApi.getMedicalOfficers(),
      ]);
      setHospitals(pending.status === 'fulfilled' ? pending.value : []);
      const verifiedList = verified.status === 'fulfilled' ? verified.value : [];
      setVerifiedHospitals(verifiedList);
      if (verifiedList.length > 0 && !selectedHospital && !manualHospital) {
        setSelectedHospital(verifiedList[0]);
      }
      if (officers.status === 'fulfilled') {
        setMedicalOfficers(officers.value);
      }
    } catch (requestError) {
      setError(extractErrorMessage(requestError));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadHospitals();
  }, [user?.role]);

  const verify = async (hospitalId: string, approved: boolean) => {
    setError('');
    setIsWorking(true);
    try {
      await onboardingApi.verifyHospital(hospitalId, approved);
      toast({
        title: approved ? 'Hospital Verified' : 'Hospital Registration Rejected',
        description: approved ? 'Hospital is now an approved receiving center.' : 'Registration status updated.',
      });
      await loadHospitals();
    } catch (requestError) {
      setError(extractErrorMessage(requestError));
    } finally {
      setIsWorking(false);
    }
  };

  const createMedicalOfficer = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');

    const trimmedName = form.name.trim();
    const trimmedEmail = form.email.trim().toLowerCase();
    const trimmedUsername = form.username.trim();

    if (!trimmedName || !trimmedEmail || !trimmedUsername) {
      setError('Please provide officer name, email, and username.');
      return;
    }

    if (!selectedHospital && manualHospital.trim().length < 2) {
      setError('Please select an assigned hospital or enter a hospital name.');
      return;
    }

    setIsWorking(true);
    try {
      const payload: any = {
        name: trimmedName,
        email: trimmedEmail,
        username: trimmedUsername,
      };

      if (selectedHospital?.id) {
        payload.hospitalId = selectedHospital.id;
        payload.hospitalName = selectedHospital.name;
      } else if (manualHospital.trim()) {
        payload.hospitalName = manualHospital.trim();
      }

      if (form.password && form.password.trim()) {
        payload.password = form.password.trim();
      }

      if (form.sendTo && form.sendTo.trim()) {
        payload.sendTo = form.sendTo.trim().toLowerCase();
      }

      const creds = await onboardingApi.createMedicalOfficer(payload);
      setCredentials(creds);
      if (creds.emailSent) {
        toast({
          title: 'Medical Officer Created & Emailed',
          description: `Login credentials dispatched to ${creds.emailSentTo || creds.email || creds.username}.`,
        });
      } else {
        toast({
          title: 'Medical Officer Created',
          description: `Credentials generated for ${creds.username}. Please copy them below.`,
        });
      }

      const updatedOfficers = await onboardingApi.getMedicalOfficers();
      setMedicalOfficers(updatedOfficers);
      setForm({ name: '', email: '', username: '', password: '', sendTo: '' });
    } catch (requestError) {
      setError(extractErrorMessage(requestError));
    } finally {
      setIsWorking(false);
    }
  };

  const resetMedicalOfficerPassword = async (medicalOfficer: TmcUser) => {
    if (!window.confirm(`Generate a new password for ${medicalOfficer.username}? The current password will stop working.`)) return;
    setError('');
    setIsWorking(true);
    try {
      const creds = await onboardingApi.resetMedicalOfficerPassword(medicalOfficer.id);
      setCredentials(creds);
      toast({
        title: 'Password Reset Successful',
        description: `New credentials generated for ${creds.username}.`,
      });
    } catch (requestError) {
      setError(extractErrorMessage(requestError));
    } finally {
      setIsWorking(false);
    }
  };

  const promptRemoveOfficer = (medicalOfficer: TmcUser) => {
    setRemovingOfficer(medicalOfficer);
    setRemovalReason('');
    setError('');
  };

  const handleConfirmRemoval = async () => {
    if (!removingOfficer || removalReason.trim().length < 3) return;
    setIsRemoving(true);
    setError('');
    try {
      const result = await onboardingApi.removeMedicalOfficer(removingOfficer.id, removalReason.trim());
      setMedicalOfficers((current) =>
        current.map((item) => (item.id === removingOfficer.id ? { ...item, status: 'REMOVED' } : item))
      );
      const emailInfo = (result as any).emailSent
        ? ` Official removal notice dispatched to ${(result as any).emailSentTo || removingOfficer.email}.`
        : ` Notification email could not be delivered.`;
      toast({
        title: 'Account Access Revoked',
        description: `${removingOfficer.username} has been removed.${emailInfo}`,
      });
      setRemovingOfficer(null);
      setRemovalReason('');
    } catch (requestError) {
      setError(extractErrorMessage(requestError));
    } finally {
      setIsRemoving(false);
    }
  };

  const copyCredentials = async () => {
    if (credentials) {
      await navigator.clipboard.writeText(`Username: ${credentials.username}\nPassword: ${credentials.temporaryPassword}`);
      toast({ title: 'Copied to clipboard' });
    }
  };

  const pendingHospitals = hospitals.filter((hospital) => hospital.status === 'PENDING_TMC');

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-3">
            <Building2 className="h-7 w-7 text-blue-600 dark:text-blue-400" />
            Hospital & Medical Officer Onboarding
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Review hospital registrations and issue credentials for Trauma Medical Officers.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadHospitals()} disabled={isLoading || isWorking}>
          <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 p-4 text-sm text-rose-700 dark:text-rose-400">
          {error}
        </div>
      )}

      {/* Pending Hospitals Queue */}
      <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
        <CardHeader className="border-b border-slate-100 dark:border-slate-800/60 pb-4">
          <CardTitle className="text-lg font-semibold flex items-center gap-2">
            Pending Hospital Registrations
          </CardTitle>
          <CardDescription>
            {isLoading ? 'Loading registrations...' : `${pendingHospitals.length} registration(s) awaiting verification.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          {pendingHospitals.length === 0 && !isLoading ? (
            <p className="text-sm text-slate-500 py-4 text-center italic">No pending hospital registrations.</p>
          ) : (
            <div className="space-y-3">
              {pendingHospitals.map((hospital) => (
                <div key={hospital.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 p-4 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{hospital.name}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {hospital.email} • Reg No: {hospital.registrationNumber || 'N/A'} • {hospital.address}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button size="sm" disabled={isWorking} onClick={() => void verify(hospital.id, true)} className="bg-emerald-600 hover:bg-emerald-700 text-white">
                      <CheckCircle className="mr-1.5 h-4 w-4" /> Verify
                    </Button>
                    <Button size="sm" disabled={isWorking} variant="destructive" onClick={() => void verify(hospital.id, false)}>
                      <XCircle className="mr-1.5 h-4 w-4" /> Reject
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create Medical Officer Card */}
      <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
        <CardHeader className="border-b border-slate-100 dark:border-slate-800/60 pb-4">
          <CardTitle className="text-lg font-semibold flex items-center gap-2 text-slate-900 dark:text-slate-100">
            <UserPlus className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            Issue Medical Officer Credentials
          </CardTitle>
          <CardDescription>
            {isSupervisor
              ? 'Provide credentials for receiving doctors and medical officers at designated hospitals.'
              : 'Authorized for TMC Supervisors and System Administrators.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-6">
          {!isSupervisor ? (
            <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/20 p-4 text-amber-800 dark:text-amber-300 text-sm">
              <p className="font-semibold">Supervisor Access Required</p>
              <p className="text-xs mt-1">
                Your current account ({user?.role || 'operator'}) does not have supervisor credentials. Switch to a TMC Supervisor account to create medical officers.
              </p>
            </div>
          ) : (
            <form onSubmit={createMedicalOfficer} className="space-y-4 max-w-2xl">
              <div className="space-y-2">
                <Label htmlFor="hospital-select" className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Hospital Assignment *
                </Label>
                <select
                  id="hospital-select"
                  className="flex h-10 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  value={selectedHospital?.id || (manualHospital ? '__manual__' : '')}
                  onChange={(event) => {
                    const found = verifiedHospitals.find((h) => h.id === event.target.value) || null;
                    setSelectedHospital(found);
                    if (event.target.value !== '__manual__') setManualHospital('');
                  }}
                >
                  <option value="">Select a verified hospital</option>
                  {verifiedHospitals.map((hospital) => (
                    <option key={hospital.id} value={hospital.id}>
                      {hospital.name} ({hospital.address || 'Verified'})
                    </option>
                  ))}
                  <option value="__manual__">Hospital not listed — enter manually</option>
                </select>
              </div>

              {(!selectedHospital || manualHospital) && (
                <div className="space-y-2">
                  <Label htmlFor="manual-hospital" className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Manual Hospital Name *
                  </Label>
                  <Input
                    id="manual-hospital"
                    placeholder="e.g., Apollo BGS Hospital"
                    value={manualHospital}
                    onChange={(event) => setManualHospital(event.target.value)}
                    minLength={2}
                    required={!selectedHospital}
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="mo-name" className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Doctor / Officer Name *
                  </Label>
                  <Input
                    id="mo-name"
                    placeholder="Dr. Rajesh Kumar"
                    value={form.name}
                    onChange={(event) => setForm({ ...form, name: event.target.value })}
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="mo-username" className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Username *
                  </Label>
                  <Input
                    id="mo-username"
                    placeholder="dr_rajesh"
                    value={form.username}
                    onChange={(event) => setForm({ ...form, username: event.target.value })}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="mo-email" className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Official Email *
                  </Label>
                  <Input
                    id="mo-email"
                    type="email"
                    placeholder="rajesh@hospital.org"
                    value={form.email}
                    onChange={(event) => setForm({ ...form, email: event.target.value })}
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="mo-sendto" className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Send Credentials To (Optional)
                  </Label>
                  <Input
                    id="mo-sendto"
                    type="email"
                    placeholder="Defaults to official email"
                    value={form.sendTo}
                    onChange={(event) => setForm({ ...form, sendTo: event.target.value })}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="mo-password" className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Temporary Password (Optional)
                  </Label>
                  <button
                    type="button"
                    onClick={() => {
                      setForm({ ...form, password: generateRandomPassword() });
                      setShowPassword(true);
                    }}
                    className="text-xs text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-medium"
                  >
                    <Sparkles className="h-3 w-3" /> Auto-generate secure password
                  </button>
                </div>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Input
                      id="mo-password"
                      type={showPassword ? 'text' : 'password'}
                      value={form.password}
                      onChange={(event) => setForm({ ...form, password: event.target.value })}
                      placeholder="Leave blank to auto-generate"
                      className="pr-10"
                    />
                    <button
                      type="button"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      onClick={() => setShowPassword((val) => !val)}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <Button
                type="submit"
                disabled={isWorking || (!selectedHospital && manualHospital.trim().length < 2)}
                className="bg-blue-600 hover:bg-blue-700 text-white font-semibold"
              >
                {isWorking ? (
                  <>
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> Creating Account...
                  </>
                ) : (
                  <>
                    <KeyRound className="h-4 w-4 mr-2" /> Create Medical Officer Account
                  </>
                )}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Generated Credentials Modal/Card */}
      {credentials && (
        <Card className="border-emerald-500/50 bg-emerald-50/20 dark:bg-emerald-950/20 shadow-md animate-in fade-in duration-300">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 text-lg">
              <KeyRound className="h-5 w-5" /> Credentials Generated Successfully
            </CardTitle>
            <CardDescription>
              Copy these credentials now. Share them securely with the Medical Officer.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {credentials.emailSent ? (
              <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-100/60 dark:bg-emerald-900/40 p-2.5 rounded-lg border border-emerald-300 dark:border-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Credentials email successfully sent to <strong>{credentials.emailSentTo || credentials.email}</strong>.</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 p-2.5 rounded-lg border border-amber-200 dark:border-amber-900/40">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                <span>Email not dispatched. Please copy and deliver these credentials manually.</span>
              </div>
            )}
            <div className="rounded-lg bg-slate-900 text-slate-100 p-4 font-mono text-sm space-y-1">
              <p><span className="text-slate-400">Username:</span> <span className="text-emerald-400 font-bold">{credentials.username}</span></p>
              <p><span className="text-slate-400">Password:</span> <span className="text-amber-300 font-bold">{credentials.temporaryPassword}</span></p>
              <p><span className="text-slate-400">Hospital:</span> {credentials.hospitalName || 'Assigned'}</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => void copyCredentials()} className="border-emerald-500/30 text-emerald-700 dark:text-emerald-300">
              <Copy className="mr-2 h-4 w-4" /> Copy Credentials
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Medical Officers Directory Table */}
      {isSupervisor && (
        <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
          <CardHeader className="border-b border-slate-100 dark:border-slate-800/60 pb-4">
            <CardTitle className="text-lg font-semibold flex items-center gap-2 text-slate-900 dark:text-slate-100">
              <Stethoscope className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              Registered Medical Officers ({medicalOfficers.length})
            </CardTitle>
            <CardDescription>
              Manage active credentials, reset passwords, or remove medical officer accounts.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            {medicalOfficers.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center italic">No medical officers registered yet.</p>
            ) : (
              <div className="space-y-3">
                {medicalOfficers.map((mo) => (
                  <div
                    key={mo.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 p-4 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{mo.name || mo.username}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Username: <span className="font-mono text-slate-700 dark:text-slate-300 font-semibold">{mo.username}</span> • {mo.email} • Hospital: <span className="text-blue-600 dark:text-blue-400 font-medium">{mo.hospitalName || 'General Emergency'}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {mo.status === 'REMOVED' ? (
                        <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900/50">
                          Revoked
                        </span>
                      ) : (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isWorking || isRemoving}
                            onClick={() => void resetMedicalOfficerPassword(mo)}
                          >
                            Reset Password
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={isWorking || isRemoving}
                            onClick={() => promptRemoveOfficer(mo)}
                          >
                            Remove
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Dedicated Removal Reason & Confirmation Modal */}
      {removingOfficer && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400">
                  <AlertCircle className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    Revoke Medical Officer Access
                  </h3>
                  <p className="text-xs text-slate-500">
                    An official revocation email will be dispatched to their registered email address.
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 border border-slate-200 dark:border-slate-800 text-sm space-y-1.5">
                <p className="text-slate-700 dark:text-slate-300">
                  <span className="font-semibold text-slate-500 text-xs uppercase tracking-wider">Officer:</span>{' '}
                  <span className="font-bold text-slate-900 dark:text-slate-100">{removingOfficer.name || removingOfficer.username}</span>
                </p>
                <p className="text-slate-700 dark:text-slate-300">
                  <span className="font-semibold text-slate-500 text-xs uppercase tracking-wider">Registered Email:</span>{' '}
                  <span className="font-mono text-blue-600 dark:text-blue-400 font-semibold">{removingOfficer.email}</span>
                </p>
                <p className="text-slate-700 dark:text-slate-300">
                  <span className="font-semibold text-slate-500 text-xs uppercase tracking-wider">Assigned Hospital:</span>{' '}
                  <span>{removingOfficer.hospitalName || 'General Emergency'}</span>
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="removal-reason" className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Reason for Account Removal <span className="text-rose-500">*</span>
                </Label>
                <textarea
                  id="removal-reason"
                  rows={3}
                  value={removalReason}
                  onChange={(e) => setRemovalReason(e.target.value)}
                  placeholder="Enter specific reason (e.g., Transfer to another regional center, tenure completed, administrative policy violation)..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/50"
                  autoFocus
                />
                <p className="text-xs text-slate-500">
                  This reason will be included in the formal notification email sent to <strong className="text-slate-700 dark:text-slate-300">{removingOfficer.email}</strong>.
                </p>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isRemoving}
                  onClick={() => {
                    setRemovingOfficer(null);
                    setRemovalReason('');
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={isRemoving || removalReason.trim().length < 3}
                  onClick={handleConfirmRemoval}
                >
                  {isRemoving ? (
                    <>
                      <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> Revoking & Sending Email...
                    </>
                  ) : (
                    'Confirm Removal & Send Email'
                  )}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TmcHospitals;
