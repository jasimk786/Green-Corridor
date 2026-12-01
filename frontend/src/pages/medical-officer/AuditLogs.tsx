import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useMedicalOfficer } from '@/contexts/MedicalOfficerContext';
import { Badge } from '@/components/ui/badge';

export const AuditLogs = () => {
  const { auditLogs } = useMedicalOfficer();
  const safeLogs = Array.isArray(auditLogs) ? auditLogs : [];

  const formatTimestamp = (ts: unknown) => {
    if (!ts) return '—';
    const d = new Date(String(ts));
    return Number.isNaN(d.getTime()) ? String(ts) : d.toLocaleString();
  };

  const toText = (val: unknown, fallback = '—') => {
    if (val === null || val === undefined || val === '') return fallback;
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Audit Logs</h1>
        <p className="text-muted-foreground mt-1">Review modification history and compliance trails</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent Modifications</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Timestamp</TableHead>
                <TableHead>Officer</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Target Entity</TableHead>
                <TableHead>Reason</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {safeLogs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-6 text-muted-foreground">
                    No audit logs available.
                  </TableCell>
                </TableRow>
              ) : (
                safeLogs.map((log, idx) => (
                  <TableRow key={log?.id || `audit-${idx}`}>
                    <TableCell className="whitespace-nowrap">
                      {formatTimestamp(log?.timestamp)}
                    </TableCell>
                    <TableCell className="font-medium">{toText(log?.officerName, 'System')}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{toText(log?.action, 'EVENT')}</Badge>
                    </TableCell>
                    <TableCell>
                      {toText(log?.entityType, 'System')} ({toText(log?.entityId, 'N/A')})
                    </TableCell>
                    <TableCell className="max-w-md truncate" title={toText(log?.reason, '')}>
                      {toText(log?.reason, '—')}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
};

