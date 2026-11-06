import { TableSkeleton } from '@/components/loading/SkeletonLoader';
import { InfiniteScroll } from '@/components/loading/InfiniteScroll';
import React, { useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { adminExtApi } from '@/services/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface AuditLog {
  id: string;
  timestamp?: string;
  user?: string;
  role?: string;
  action?: string;
  module?: string;
  reason?: string;
  ip_address?: string;
  success?: boolean;
}

const AdminAuditLogs: React.FC = () => {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [displayCount, setDisplayCount] = useState(25);

  const load = async () => {
    setIsLoading(true);
    setError('');
    try {
      const data = await adminExtApi.getAuditLogs();
      setLogs(Array.isArray(data) ? data.filter((item) => item && typeof item === 'object').map((item, index) => ({ ...item, id: String(item.id || item._id || `log-${index}`) })) as AuditLog[] : []);
    } catch {
      setLogs([]);
      setError('Unable to load audit logs.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const hasMore = displayCount < filtered.length;
  const loadMore = async () => {
    setDisplayCount(prev => Math.min(prev + 20, filtered.length));
  };

  const filtered = logs.filter((l) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      (l.user || '').toLowerCase().includes(q) ||
      (l.action || '').toLowerCase().includes(q) ||
      (l.module || '').toLowerCase().includes(q) ||
      (l.role || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Audit Logs</h1>
          <p className="text-muted-foreground">System-wide activity and compliance trail</p>
        </div>
        {error && <Card className="border-destructive"><CardContent className="p-4 text-sm text-destructive">{error}</CardContent></Card>}
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}>
          <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input placeholder="Search logs..." className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{isLoading ? 'Loading...' : `${filtered.length} log${filtered.length !== 1 ? 's' : ''}`}</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <TableSkeleton rows={8} columns={7} />
          ) : filtered.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No audit logs found.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Timestamp</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Module</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Result</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.slice(0, displayCount).map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="whitespace-nowrap text-xs">
                        {log.timestamp ? new Date(log.timestamp).toLocaleString() : '—'}
                      </TableCell>
                      <TableCell>{log.user || '—'}</TableCell>
                      <TableCell><Badge variant="outline">{log.role || '—'}</Badge></TableCell>
                      <TableCell>{log.action || '—'}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{log.module || '—'}</TableCell>
                      <TableCell className="max-w-[200px] truncate text-xs" title={log.reason}>{log.reason || '—'}</TableCell>
                      <TableCell>
                        <Badge className={log.success === false ? 'bg-red-500 hover:bg-red-600' : 'bg-green-500 hover:bg-green-600'}>
                          {log.success === false ? 'Failed' : 'OK'}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {!isLoading && filtered.length > 0 && (
            <InfiniteScroll
              hasMore={hasMore}
              isLoading={false}
              onLoadMore={loadMore}
              endMessage={`Showing all ${filtered.length} audit logs`}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default AdminAuditLogs;
