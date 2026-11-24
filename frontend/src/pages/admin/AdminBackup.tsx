import React, { useEffect, useState } from 'react';
import {
  Database,
  Shield,
  ShieldCheck,
  RefreshCw,
  Download,
  RotateCcw,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Clock,
  HardDrive,
  FileArchive,
  Layers,
  Key,
  Calendar,
  AlertCircle,
  Copy,
  Check,
  Search,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { backupApi } from '@/services/api';

interface SystemStatus {
  status: string;
  connected: boolean;
  ping_ms: number;
  provider: {
    is_atlas: boolean;
    provider_name: string;
    ssl_enabled: boolean;
    masked_host: string;
    database_name: string;
    backup_engine: string;
    storage_path: string;
  };
  database_name: string;
  total_collections: number;
  total_documents: number;
  data_size_bytes?: number;
  storage_size_bytes?: number;
  indexes_size_bytes?: number;
  last_backup?: {
    backup_id?: string;
    created_at?: string;
    file_size_bytes?: number;
    total_documents?: number;
    trigger?: string;
  };
  next_scheduled_backup?: string;
  is_backup_running?: boolean;
  backup_storage?: {
    total_backups_count: number;
    total_storage_bytes: number;
    directory: string;
  };
}

interface BackupRecord {
  backup_id: string;
  filename: string;
  created_at: string;
  duration_sec: number;
  total_collections: number;
  total_documents: number;
  file_size_bytes: number;
  checksum_sha256: string;
  is_encrypted: boolean;
  trigger: string;
  initiated_by: string;
  status: string;
  file_exists: boolean;
  note?: string;
}

export const AdminBackup: React.FC = () => {
  const { toast } = useToast();
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [history, setHistory] = useState<BackupRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  // Create Modal State
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createNote, setCreateNote] = useState('');
  const [encryptBackup, setEncryptBackup] = useState(true);
  const [isCreating, setIsCreating] = useState(false);

  // Restore Modal State
  const [isRestoreOpen, setIsRestoreOpen] = useState(false);
  const [selectedBackup, setSelectedBackup] = useState<BackupRecord | null>(null);
  const [restoreTargetMode, setRestoreTargetMode] = useState<'separate' | 'production'>('separate');
  const [customTargetDb, setCustomTargetDb] = useState('green_corridor_test_recovery');
  const [confirmationInput, setConfirmationInput] = useState('');
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreReport, setRestoreReport] = useState<any | null>(null);

  // Delete Modal State
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [backupToDelete, setBackupToDelete] = useState<BackupRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Verification state
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  const loadData = async (silent = false) => {
    if (!silent) setIsLoading(true);
    setIsRefreshing(true);
    try {
      const [statusRes, historyRes] = await Promise.all([
        backupApi.getStatus(),
        backupApi.getHistory(),
      ]);
      setStatus(statusRes);
      setHistory(Array.isArray(historyRes) ? historyRes : []);
    } catch (err: any) {
      toast({
        title: 'Error loading backup status',
        description: err.response?.data?.detail || err.message || 'Failed to connect to backup service',
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
    const interval = setInterval(() => loadData(true), 15000);
    return () => clearInterval(interval);
  }, []);

  const handleCreateBackup = async () => {
    setIsCreating(true);
    try {
      const res = await backupApi.createBackup({
        note: createNote,
        encrypt: encryptBackup,
      });
      toast({
        title: 'Backup Created Successfully',
        description: `Archive ${res.backup?.filename || 'created'} with ${res.backup?.total_documents?.toLocaleString()} records.`,
      });
      setIsCreateOpen(false);
      setCreateNote('');
      loadData(true);
    } catch (err: any) {
      toast({
        title: 'Backup Failed',
        description: err.response?.data?.detail || err.message || 'Could not generate backup archive',
        variant: 'destructive',
      });
    } finally {
      setIsCreating(false);
    }
  };

  const handleVerify = async (backupId: string) => {
    setVerifyingId(backupId);
    try {
      const res = await backupApi.verifyBackup(backupId);
      const isOk = res.verification?.status === 'VALID';
      toast({
        title: isOk ? 'Backup Verified Valid' : 'Integrity Issue Detected',
        description: `SHA-256 hash valid: ${res.verification?.hash_valid ? 'YES' : 'NO'}, Archive readable: ${res.verification?.archive_readable ? 'YES' : 'NO'}.`,
        variant: isOk ? 'default' : 'destructive',
      });
    } catch (err: any) {
      toast({
        title: 'Verification Failed',
        description: err.response?.data?.detail || err.message,
        variant: 'destructive',
      });
    } finally {
      setVerifyingId(null);
    }
  };

  const handleDownload = async (backup: BackupRecord) => {
    try {
      toast({
        title: 'Starting Download',
        description: `Downloading ${backup.filename}...`,
      });
      await backupApi.downloadBackupBlob(backup.backup_id, backup.filename);
    } catch (err: any) {
      toast({
        title: 'Download Failed',
        description: err.response?.data?.detail || 'Unauthorized or file missing',
        variant: 'destructive',
      });
    }
  };

  const handleRestore = async () => {
    if (!selectedBackup) return;
    if (confirmationInput.trim() !== 'RESTORE_DATABASE') {
      toast({
        title: 'Confirmation Mismatch',
        description: 'You must type "RESTORE_DATABASE" exactly to proceed.',
        variant: 'destructive',
      });
      return;
    }

    setIsRestoring(true);
    try {
      const targetDb = restoreTargetMode === 'separate' ? customTargetDb.trim() : undefined;
      const res = await backupApi.restoreBackup({
        backup_id: selectedBackup.backup_id,
        target_database: targetDb,
        confirm: true,
        confirmation_text: 'RESTORE_DATABASE',
      });

      setRestoreReport(res.report);
      toast({
        title: 'Restoration Completed Successfully',
        description: `Restored ${res.report?.total_documents_restored?.toLocaleString()} documents across ${res.report?.total_collections_restored} collections in ${res.report?.duration_sec}s.`,
      });
      loadData(true);
    } catch (err: any) {
      toast({
        title: 'Restoration Failed',
        description: err.response?.data?.detail || err.message,
        variant: 'destructive',
      });
    } finally {
      setIsRestoring(false);
    }
  };

  const handleDelete = async () => {
    if (!backupToDelete) return;
    setIsDeleting(true);
    try {
      await backupApi.deleteBackup(backupToDelete.backup_id);
      toast({
        title: 'Backup Deleted',
        description: `Removed ${backupToDelete.filename} from storage and history.`,
      });
      setIsDeleteOpen(false);
      setBackupToDelete(null);
      loadData(true);
    } catch (err: any) {
      toast({
        title: 'Delete Failed',
        description: err.response?.data?.detail || err.message,
        variant: 'destructive',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedHash(id);
    setTimeout(() => setCopiedHash(null), 2000);
  };

  const formatBytes = (bytes: number) => {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`;
  };

  const formatDate = (isoStr?: string) => {
    if (!isoStr) return '—';
    try {
      return new Date(isoStr).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
    } catch {
      return isoStr;
    }
  };

  const filteredHistory = history.filter(
    (b) =>
      b.filename.toLowerCase().includes(searchTerm.toLowerCase()) ||
      b.trigger.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (b.note && b.note.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
              <Database className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
                Database Automated Backup & Disaster Recovery
              </h1>
              <p className="text-sm text-muted-foreground">
                PulseCorridorEx Enterprise MongoDB Backup System with AES-256 encryption & integrity verification
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadData()}
            disabled={isRefreshing}
            className="h-9 gap-1.5"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            Refresh
          </Button>

          <Button
            size="sm"
            onClick={() => setIsCreateOpen(true)}
            className="h-9 gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-xs"
          >
            <FileArchive className="h-4 w-4" />
            Create Backup Now
          </Button>
        </div>
      </div>

      {/* Live Warning / In Progress Banner */}
      {status?.is_backup_running && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-amber-800 dark:text-amber-300 flex items-center gap-3">
          <RefreshCw className="h-5 w-5 animate-spin shrink-0 text-amber-600" />
          <div className="text-sm">
            <strong>Backup Operation In Progress:</strong> An active backup or restore process is currently running on the MongoDB cluster. Concurrency locks are active.
          </div>
        </div>
      )}

      {/* Infrastructure Status Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Provider */}
        <Card className="border-slate-200/90 dark:border-slate-800 shadow-xs">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase text-slate-500 tracking-wider">Database Provider</span>
              <Badge variant={status?.connected ? 'default' : 'destructive'} className="text-[10px] uppercase font-mono">
                {status?.connected ? 'CONNECTED' : 'OFFLINE'}
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              {status?.provider.provider_name || 'Detecting...'}
            </div>
            <p className="text-xs text-muted-foreground mt-1 truncate">
              Cluster: <span className="font-mono text-emerald-600 font-semibold">{status?.provider.masked_host}</span>
            </p>
            <div className="mt-2.5 pt-2.5 border-t flex items-center justify-between text-xs text-slate-500">
              <span>Ping Latency:</span>
              <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">{status?.ping_ms} ms</span>
            </div>
          </CardContent>
        </Card>

        {/* Card 2: Database Volume */}
        <Card className="border-slate-200/90 dark:border-slate-800 shadow-xs">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase text-slate-500 tracking-wider">Active Database</span>
              <Layers className="h-4 w-4 text-blue-500" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100">
              {status?.total_documents?.toLocaleString() || 0}
              <span className="text-xs font-sans font-normal text-muted-foreground ml-1.5">documents</span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Database: <span className="font-mono font-bold text-blue-600">{status?.database_name}</span>
            </p>
            <div className="mt-2.5 pt-2.5 border-t flex items-center justify-between text-xs text-slate-500">
              <span>Total Collections:</span>
              <span className="font-semibold text-slate-700 dark:text-slate-300">{status?.total_collections} collections</span>
            </div>
          </CardContent>
        </Card>

        {/* Card 3: Last Backup */}
        <Card className="border-slate-200/90 dark:border-slate-800 shadow-xs">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase text-slate-500 tracking-wider">Last Successful Backup</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {formatDate(status?.last_backup?.created_at)}
            </div>
            <p className="text-xs text-muted-foreground mt-1 truncate">
              ID: <span className="font-mono text-[11px]">{status?.last_backup?.backup_id || 'None yet'}</span>
            </p>
            <div className="mt-2.5 pt-2.5 border-t flex items-center justify-between text-xs text-slate-500">
              <span>Size:</span>
              <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                {formatBytes(status?.last_backup?.file_size_bytes || 0)}
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Card 4: Schedule & Retention */}
        <Card className="border-slate-200/90 dark:border-slate-800 shadow-xs">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase text-slate-500 tracking-wider">Automated Schedule</span>
              <Clock className="h-4 w-4 text-purple-500" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Daily at 02:00 UTC
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Next: <span className="font-medium text-slate-700 dark:text-slate-300">{formatDate(status?.next_scheduled_backup)}</span>
            </p>
            <div className="mt-2.5 pt-2.5 border-t flex items-center justify-between text-xs text-slate-500">
              <span>Retention:</span>
              <span className="font-semibold text-purple-600">7d Daily • 4w Weekly • 6m Monthly</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Storage & Engine Architecture Summary */}
      <Card className="bg-slate-50/50 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800">
        <CardContent className="p-4 sm:p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-blue-500/10 text-blue-600 border border-blue-500/20">
              <HardDrive className="h-5 w-5" />
            </div>
            <div className="space-y-0.5">
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                Backup Storage Directory:
                <code className="text-xs bg-slate-200/80 dark:bg-slate-800 px-2 py-0.5 rounded font-mono text-slate-700 dark:text-slate-300">
                  {status?.backup_storage?.directory}
                </code>
              </h4>
              <p className="text-xs text-muted-foreground">
                Protected by AES-256 Fernet cryptographic encryption. Stored safely outside web root and excluded from git commits.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs shrink-0 font-medium">
            <div className="text-right">
              <span className="text-slate-500">Total Archives:</span>{' '}
              <strong className="text-slate-900 dark:text-slate-100 font-mono">{status?.backup_storage?.total_backups_count || 0}</strong>
            </div>
            <div className="text-right">
              <span className="text-slate-500">Disk Used:</span>{' '}
              <strong className="text-slate-900 dark:text-slate-100 font-mono">{formatBytes(status?.backup_storage?.total_storage_bytes || 0)}</strong>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* History Table Card */}
      <Card className="border-slate-200/90 dark:border-slate-800 shadow-xs">
        <CardHeader className="pb-3 border-b">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-lg font-bold">Backup Registry & Archive History</CardTitle>
              <CardDescription className="text-xs">
                Inspect, verify cryptographic checksums, download, or initiate safe restorations.
              </CardDescription>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Search backups..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9 h-9 text-xs"
              />
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-900/60 border-b text-slate-500 uppercase tracking-wider font-semibold">
                  <th className="py-3 px-4">Created Date</th>
                  <th className="py-3 px-4">Filename & ID</th>
                  <th className="py-3 px-4">Trigger / Source</th>
                  <th className="py-3 px-4">Records</th>
                  <th className="py-3 px-4">Size</th>
                  <th className="py-3 px-4">Encryption</th>
                  <th className="py-3 px-4">SHA-256 Checksum</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-normal">
                {isLoading ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-slate-400">
                      <RefreshCw className="h-6 w-6 animate-spin mx-auto mb-2 text-emerald-600" />
                      Loading backup registry...
                    </td>
                  </tr>
                ) : filteredHistory.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-slate-400">
                      <FileArchive className="h-8 w-8 mx-auto mb-2 text-slate-300" />
                      No database backups found. Click &quot;Create Backup Now&quot; to generate your first snapshot.
                    </td>
                  </tr>
                ) : (
                  filteredHistory.map((item) => (
                    <tr key={item.backup_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition-colors">
                      <td className="py-3.5 px-4 whitespace-nowrap font-medium text-slate-900 dark:text-slate-100">
                        {formatDate(item.created_at)}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                          {item.filename}
                        </div>
                        {item.note && <div className="text-[11px] text-slate-500 italic mt-0.5">{item.note}</div>}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <Badge
                          variant="outline"
                          className={`text-[10px] uppercase font-bold tracking-wider ${
                            item.trigger === 'SCHEDULED'
                              ? 'border-purple-300 text-purple-700 bg-purple-50 dark:bg-purple-950/30'
                              : item.trigger.includes('SNAPSHOT')
                              ? 'border-amber-300 text-amber-700 bg-amber-50 dark:bg-amber-950/30'
                              : 'border-blue-300 text-blue-700 bg-blue-50 dark:bg-blue-950/30'
                          }`}
                        >
                          {item.trigger}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap font-mono">
                        <strong>{item.total_documents.toLocaleString()}</strong> docs
                        <span className="text-[10px] text-slate-400 block">{item.total_collections} collections</span>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap font-mono font-medium">
                        {formatBytes(item.file_size_bytes)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {item.is_encrypted ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800">
                            <Key className="h-3 w-3" /> AES-256
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400 font-mono">Standard GZIP</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap font-mono text-[11px]">
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-600 dark:text-slate-400">
                            {item.checksum_sha256 ? `${item.checksum_sha256.substring(0, 10)}...` : '—'}
                          </span>
                          {item.checksum_sha256 && (
                            <button
                              type="button"
                              onClick={() => copyToClipboard(item.checksum_sha256, item.backup_id)}
                              className="text-slate-400 hover:text-slate-600 p-0.5 rounded"
                              title="Copy SHA-256 Checksum"
                            >
                              {copiedHash === item.backup_id ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <Badge variant={item.status === 'SUCCESS' ? 'default' : 'destructive'} className="text-[10px] font-bold">
                          {item.status}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {/* Verify */}
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs text-slate-600 hover:text-slate-900"
                            onClick={() => handleVerify(item.backup_id)}
                            disabled={verifyingId === item.backup_id}
                            title="Verify Hash & Decryption"
                          >
                            <ShieldCheck className={`h-3.5 w-3.5 ${verifyingId === item.backup_id ? 'animate-spin text-emerald-600' : ''}`} />
                          </Button>

                          {/* Download */}
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs text-blue-600 hover:text-blue-800 hover:bg-blue-50"
                            onClick={() => handleDownload(item)}
                            title="Download Backup"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </Button>

                          {/* Restore */}
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs text-amber-600 hover:text-amber-800 hover:bg-amber-50"
                            onClick={() => {
                              setSelectedBackup(item);
                              setConfirmationInput('');
                              setRestoreReport(null);
                              setIsRestoreOpen(true);
                            }}
                            title="Restore Database"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </Button>

                          {/* Delete */}
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs text-rose-600 hover:text-rose-800 hover:bg-rose-50"
                            onClick={() => {
                              setBackupToDelete(item);
                              setIsDeleteOpen(true);
                            }}
                            title="Delete Backup"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* CREATE BACKUP MODAL */}
      <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileArchive className="h-5 w-5 text-emerald-600" />
              Generate On-Demand MongoDB Backup
            </DialogTitle>
            <DialogDescription className="text-xs">
              Captures all 33 collections, documents, index configurations, and metadata into a timestamped compressed archive.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Administrative Note (Optional)</Label>
              <Input
                placeholder="e.g. Pre-deployment baseline snapshot"
                value={createNote}
                onChange={(e) => setCreateNote(e.target.value)}
                className="text-xs h-9"
              />
            </div>

            <div className="flex items-center justify-between p-3 rounded-lg border bg-slate-50 dark:bg-slate-900/40">
              <div className="space-y-0.5">
                <Label className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Shield className="h-3.5 w-3.5 text-emerald-600" />
                  AES-256 Cryptographic Encryption
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Encrypt archive on disk with Fernet master key before saving.
                </p>
              </div>
              <Switch checked={encryptBackup} onCheckedChange={setEncryptBackup} />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setIsCreateOpen(false)} disabled={isCreating}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleCreateBackup}
              disabled={isCreating}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
            >
              {isCreating ? <RefreshCw className="h-4 w-4 mr-1.5 animate-spin" /> : null}
              {isCreating ? 'Generating Archive...' : 'Start Backup Job'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* RESTORE DATABASE MODAL */}
      <Dialog open={isRestoreOpen} onOpenChange={setIsRestoreOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-600">
              <AlertTriangle className="h-5 w-5" />
              Database Restoration & Disaster Recovery
            </DialogTitle>
            <DialogDescription className="text-xs">
              Restores collections, documents, and index structures from archive{' '}
              <strong className="font-mono text-slate-800 dark:text-slate-200">{selectedBackup?.filename}</strong>.
            </DialogDescription>
          </DialogHeader>

          {restoreReport ? (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 space-y-3">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold text-sm">
                <CheckCircle2 className="h-5 w-5" /> Restoration Verified & Completed!
              </div>
              <div className="text-xs space-y-1 font-mono text-slate-700 dark:text-slate-300">
                <div>Target Database: <strong>{restoreReport.target_database}</strong></div>
                <div>Documents Restored: <strong>{restoreReport.total_documents_restored?.toLocaleString()}</strong></div>
                <div>Collections Restored: <strong>{restoreReport.total_collections_restored}</strong></div>
                <div>Duration: <strong>{restoreReport.duration_sec}s</strong></div>
                {restoreReport.pre_restore_snapshot_id && (
                  <div className="text-emerald-600 text-[11px] pt-1 border-t">
                    Safety Parachute ID: {restoreReport.pre_restore_snapshot_id}
                  </div>
                )}
              </div>
              <Button size="sm" className="w-full mt-2" onClick={() => setIsRestoreOpen(false)}>
                Done
              </Button>
            </div>
          ) : (
            <div className="space-y-4 py-2">
              {/* Safety parachute alert */}
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
                <div>
                  <strong>Safety Parachute Guarantee:</strong> An automatic pre-restoration snapshot will be generated before any existing collections are altered.
                </div>
              </div>

              {/* Destination choice */}
              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-500">Target Database</Label>
                
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label
                    className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                      restoreTargetMode === 'separate'
                        ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20 font-bold text-emerald-900 dark:text-emerald-200'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <input
                      type="radio"
                      name="restoreMode"
                      className="sr-only"
                      checked={restoreTargetMode === 'separate'}
                      onChange={() => setRestoreTargetMode('separate')}
                    />
                    <div>Separate Test Database</div>
                    <span className="text-[10px] font-normal text-muted-foreground block mt-0.5">
                      Safe isolated verification
                    </span>
                  </label>

                  <label
                    className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                      restoreTargetMode === 'production'
                        ? 'border-rose-500 bg-rose-50/50 dark:bg-rose-950/20 font-bold text-rose-900 dark:text-rose-200'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <input
                      type="radio"
                      name="restoreMode"
                      className="sr-only"
                      checked={restoreTargetMode === 'production'}
                      onChange={() => setRestoreTargetMode('production')}
                    />
                    <div>Active Production DB</div>
                    <span className="text-[10px] font-normal text-muted-foreground block mt-0.5">
                      Overwrites current data
                    </span>
                  </label>
                </div>
              </div>

              {restoreTargetMode === 'separate' && (
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Test Database Name</Label>
                  <Input
                    value={customTargetDb}
                    onChange={(e) => setCustomTargetDb(e.target.value)}
                    placeholder="green_corridor_test"
                    className="text-xs font-mono h-9"
                  />
                  <p className="text-[10px] text-slate-400">
                    Restores into this isolated database so you can inspect integrity without touching live operations.
                  </p>
                </div>
              )}

              {/* Confirmation challenge */}
              <div className="space-y-1.5 pt-2 border-t">
                <Label className="text-xs font-bold text-rose-600 dark:text-rose-400">
                  Type <span className="font-mono underline">RESTORE_DATABASE</span> to confirm:
                </Label>
                <Input
                  value={confirmationInput}
                  onChange={(e) => setConfirmationInput(e.target.value)}
                  placeholder="RESTORE_DATABASE"
                  className="font-mono text-xs h-9 uppercase"
                />
              </div>

              <DialogFooter className="gap-2 sm:gap-0 pt-2">
                <Button variant="outline" size="sm" onClick={() => setIsRestoreOpen(false)} disabled={isRestoring}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={handleRestore}
                  disabled={isRestoring || confirmationInput.trim() !== 'RESTORE_DATABASE'}
                  className="font-semibold"
                >
                  {isRestoring ? <RefreshCw className="h-4 w-4 mr-1.5 animate-spin" /> : null}
                  {isRestoring ? 'Applying Restoration...' : 'Execute Restoration'}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* DELETE CONFIRMATION MODAL */}
      <Dialog open={isDeleteOpen} onOpenChange={setIsDeleteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-600">
              <Trash2 className="h-5 w-5" />
              Delete Backup Archive
            </DialogTitle>
            <DialogDescription className="text-xs">
              Are you sure you want to permanently remove this backup? This cannot be undone.
            </DialogDescription>
          </DialogHeader>

          {backupToDelete && (
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border text-xs font-mono space-y-1">
              <div>Filename: <strong>{backupToDelete.filename}</strong></div>
              <div>Size: <strong>{formatBytes(backupToDelete.file_size_bytes)}</strong></div>
              <div>Created: <strong>{formatDate(backupToDelete.created_at)}</strong></div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setIsDeleteOpen(false)} disabled={isDeleting}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={handleDelete}
              disabled={isDeleting}
              className="font-semibold"
            >
              {isDeleting ? <RefreshCw className="h-4 w-4 mr-1.5 animate-spin" /> : null}
              {isDeleting ? 'Deleting...' : 'Delete Permanently'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminBackup;
