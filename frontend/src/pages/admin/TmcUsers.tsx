/* eslint-disable react-hooks/exhaustive-deps */
import React, { useState } from 'react';
import { Copy, CheckCircle2, Eye, EyeOff, KeyRound, RefreshCw, UserPlus, Mail, ShieldCheck, UserMinus } from 'lucide-react';
import { adminApi } from '@/services/api';
import { IssuedCredentials, TmcUser } from '@/types';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

function randomPassword() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from({ length: 14 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

const TmcUsers: React.FC = () => {
  const [form, setForm] = useState({ name: '', email: '', username: '', tmcRole: 'operator' as 'operator' | 'supervisor', password: '', sendTo: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [credentials, setCredentials] = useState<IssuedCredentials | null>(null);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [tmcUsers, setTmcUsers] = useState<TmcUser[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState(true);
  const [resettingUserId, setResettingUserId] = useState<string | null>(null);
  const [removingUserId, setRemovingUserId] = useState<string | null>(null);

  const update = (field: keyof typeof form, value: string) => setForm((current) => ({ ...current, [field]: value }));

  const normalizeTmcUsers = (value: unknown): TmcUser[] => {
    if (!Array.isArray(value)) return [];
    return value
      .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
      .map((item, index) => ({
        id: String(item.id || item._id || `tmc-user-${index}`),
        name: typeof item.name === 'string' ? item.name : '',
        email: typeof item.email === 'string' ? item.email : '',
        username: typeof item.username === 'string' ? item.username : '',
        role: typeof item.role === 'string' ? item.role as TmcUser['role'] : 'tmc-operator',
        status: typeof item.status === 'string' ? item.status : 'UNKNOWN',
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : undefined,
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
        removalReason: typeof item.removalReason === 'string' ? item.removalReason : undefined,
        removedAt: typeof item.removedAt === 'string' ? item.removedAt : undefined,
      }));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setCredentials(null);
    setIsSubmitting(true);
    try {
      setCredentials(await adminApi.createTmc(form));
      await loadTmcUsers();
      setForm({ name: '', email: '', username: '', tmcRole: 'operator', password: '', sendTo: '' });
    } catch (requestError) {
      const response = requestError as { response?: { data?: { detail?: string } }; message?: string };
      setError(response.response?.data?.detail || response.message || 'Unable to create the TMC account.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const loadTmcUsers = async () => {
    setIsLoadingUsers(true);
    try {
      const users = await adminApi.getTmcUsers();
      setTmcUsers(normalizeTmcUsers(users));
    } catch (requestError) {
      const response = requestError as { response?: { data?: { detail?: string } }; message?: string };
      setError(response.response?.data?.detail || response.message || 'Unable to load TMC users.');
    } finally {
      setIsLoadingUsers(false);
    }
  };

  React.useEffect(() => { void loadTmcUsers(); }, []);

  const copyCredentials = async () => {
    if (!credentials) return;
    await navigator.clipboard.writeText(`Username: ${credentials.username}\nPassword: ${credentials.temporaryPassword}`);
  };

  const resetPassword = async (user: TmcUser) => {
    if (!window.confirm(`Generate a new password for ${user.username}? The current password will stop working.`)) return;
    setError('');
    setResettingUserId(user.id);
    try {
      setCredentials(await adminApi.resetTmcPassword(user.id));
    } catch (requestError) {
      const response = requestError as { response?: { data?: { detail?: string } }; message?: string };
      setError(response.response?.data?.detail || response.message || 'Unable to reset the TMC password.');
    } finally {
      setResettingUserId(null);
    }
  };

  const removeUser = async (user: TmcUser) => {
    const reason = window.prompt(`Why are you removing ${user.username || user.name}?`);
    if (!reason || reason.trim().length < 3) {
      if (reason !== null) setError('A removal reason of at least 3 characters is required.');
      return;
    }
    setError('');
    setRemovingUserId(user.id);
    try {
      await adminApi.removeTmcUser(user.id, reason.trim());
      await loadTmcUsers();
    } catch (requestError) {
      const response = requestError as { response?: { data?: { detail?: string } }; message?: string };
      setError(response.response?.data?.detail || response.message || 'Unable to remove the TMC user.');
    } finally {
      setRemovingUserId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div><h1 className="text-2xl font-bold">TMC Users</h1><p className="text-muted-foreground">Manage traffic management center operator and supervisor accounts.</p></div>
        <Button type="button" variant="outline" size="sm" onClick={() => void loadTmcUsers()} disabled={isLoadingUsers}>
          <RefreshCw className={`mr-2 h-4 w-4 ${isLoadingUsers ? 'animate-spin' : ''}`} />Refresh
        </Button>
      </div>
      <Card className="mx-auto max-w-2xl">
        <CardHeader><CardTitle className="flex items-center gap-2"><UserPlus className="h-5 w-5" />Create TMC account</CardTitle><CardDescription>Leave password blank to auto-generate a secure one.</CardDescription></CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
            <div className="space-y-2"><Label htmlFor="tmc-name">Full name</Label><Input id="tmc-name" value={form.name} onChange={(e) => update('name', e.target.value)} required /></div>
            <div className="space-y-2"><Label htmlFor="tmc-email">Email</Label><Input id="tmc-email" type="email" value={form.email} onChange={(e) => update('email', e.target.value)} required /></div>
            <div className="space-y-2"><Label htmlFor="tmc-username">Username</Label><Input id="tmc-username" value={form.username} onChange={(e) => update('username', e.target.value)} required /></div>
            <div className="space-y-2"><Label htmlFor="tmc-role">TMC role</Label><select id="tmc-role" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.tmcRole} onChange={(e) => update('tmcRole', e.target.value)}><option value="operator">Operator</option><option value="supervisor">Supervisor</option></select></div>
            <div className="space-y-2"><Label htmlFor="tmc-password">Password <span className="text-muted-foreground">(optional)</span></Label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Input id="tmc-password" type={showPassword ? 'text' : 'password'} value={form.password} onChange={(e) => update('password', e.target.value)} placeholder="Leave blank to auto-generate" className="pr-10" />
                  <button type="button" className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" onClick={() => setShowPassword((v) => !v)}>{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                </div>
                <Button type="button" variant="outline" size="icon" title="Generate random password" aria-label="Generate random password" onClick={() => { update('password', randomPassword()); setShowPassword(true); }}><RefreshCw className="h-4 w-4" /></Button>
              </div>
            </div>
            <div className="space-y-2"><Label htmlFor="tmc-sendto">Send credentials to email <span className="text-muted-foreground">(optional — defaults to account email)</span></Label><Input id="tmc-sendto" type="email" value={form.sendTo} onChange={(e) => update('sendTo', e.target.value)} placeholder="e.g. manager@hospital.com" /></div>
            <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Creating...' : 'Create TMC account'}</Button>
          </form>
        </CardContent>
      </Card>
      {credentials && <Card className="max-w-2xl border-success"><CardHeader><CardTitle className="flex items-center gap-2"><KeyRound className="h-5 w-5" />Credentials created</CardTitle><CardDescription>Copy these credentials and provide them securely to the TMC user. The password will not be shown again.</CardDescription></CardHeader><CardContent className="space-y-3"><div className="rounded-md bg-muted p-4 font-mono text-sm"><p>Username: {credentials.username}</p><p>Password: {credentials.temporaryPassword}</p><p>Role: {credentials.role}</p></div>{(credentials as IssuedCredentials & { emailSent?: boolean; emailSentTo?: string }).emailSent ? <p className="text-sm text-green-600"><CheckCircle2 className="h-3.5 w-3.5 inline mr-1" /> Credentials emailed to {(credentials as IssuedCredentials & { emailSent?: boolean; emailSentTo?: string }).emailSentTo}</p> : <p className="text-sm text-muted-foreground">Email not sent — copy and share manually.</p>}<Button type="button" variant="outline" onClick={() => void copyCredentials()}><Copy className="mr-2 h-4 w-4" />Copy credentials</Button></CardContent></Card>}
      <Card className="max-w-6xl"><CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5" />Registered TMC users</CardTitle><CardDescription>Complete account details are shown below. Passwords are never displayed. Removal requires a reason and is recorded.</CardDescription></CardHeader><CardContent>{isLoadingUsers ? <p className="text-sm text-muted-foreground">Loading TMC users...</p> : tmcUsers.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No TMC users registered yet.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b"><th className="p-3">User</th><th className="p-3">Username</th><th className="p-3">Email</th><th className="p-3">Role</th><th className="p-3">Status</th><th className="p-3">Created / Updated</th><th className="p-3">Removal reason</th><th className="p-3">Actions</th></tr></thead><tbody>{tmcUsers.map((tmcUser) => { const role = tmcUser.role || 'tmc-operator'; const status = tmcUser.status || 'UNKNOWN'; const removed = status === 'REMOVED'; return <tr key={tmcUser.id} className="border-b align-top"><td className="p-3"><div className="font-medium">{tmcUser.name || 'Unnamed user'}</div><div className="font-mono text-xs text-muted-foreground">ID: {tmcUser.id}</div></td><td className="p-3">{tmcUser.username || '—'}</td><td className="p-3"><div className="flex items-center gap-1"><Mail className="h-3 w-3 text-muted-foreground" />{tmcUser.email || '—'}</div></td><td className="p-3 capitalize">{role.replace('tmc-', '')}</td><td className="p-3"><Badge variant={status === 'ACTIVE' ? 'default' : 'secondary'}>{status}</Badge></td><td className="p-3 text-xs text-muted-foreground"><div>{tmcUser.createdAt ? new Date(tmcUser.createdAt).toLocaleDateString() : '—'}</div>{tmcUser.updatedAt && <div>Updated {new Date(tmcUser.updatedAt).toLocaleDateString()}</div>}</td><td className="max-w-xs p-3 text-xs text-muted-foreground">{tmcUser.removalReason || (removed ? 'Reason not recorded' : '—')}</td><td className="p-3"><div className="flex flex-col gap-2"><Button type="button" size="sm" variant="outline" disabled={resettingUserId === tmcUser.id || removed} onClick={() => void resetPassword(tmcUser)}>{resettingUserId === tmcUser.id ? 'Resetting...' : 'Reset password'}</Button>{!removed && <Button type="button" size="sm" variant="destructive" disabled={removingUserId === tmcUser.id} onClick={() => void removeUser(tmcUser)}><UserMinus className="mr-1 h-4 w-4" />{removingUserId === tmcUser.id ? 'Removing...' : 'Remove user'}</Button>}</div></td></tr>; })}</tbody></table></div>}</CardContent></Card>
    </div>
  );
};

export default TmcUsers;
