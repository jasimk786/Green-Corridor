/* eslint-disable react-hooks/exhaustive-deps */
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useState, useEffect } from 'react';
import { AdminLayout } from '@/components/AdminLayout';
import { adminApi } from '@/services/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { Router, Search, Loader2 } from 'lucide-react';

const AdminAuditLogs: React.FC = () => {
  const [logs, setLogs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filters, setFilters] = useState({
    user: '',
    role: '',
    action: '',
    module: '',
    dateFrom: '',
    dateTo: '',
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [pagination, setPagination] = useState({ page: 1, limit: 50, total: 0 });
  const { toast } = useToast();

  useEffect(() => {
    fetchAuditLogs();
  }, []);

  const fetchAuditLogs = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams({
        page: pagination.page.toString(),
        limit: pagination.limit.toString(),
        ...filters,
        search: searchQuery,
      });

      const resp = await adminApi.getAuditLogs(params);
      setLogs(resp.data);
      setPagination({
        page: pagination.page,
        limit: pagination.limit,
        total: resp.total,
      });
    } catch (error: any) {
      console.error('Failed to fetch audit logs:', error);
      toast({
        title: 'Error',
        description: error.message || 'Failed to fetch audit logs',
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleFilterChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    setFilters(prev => ({
      ...prev,
      [name]: type === 'date' ? value : (value || ''),
    }));
  };

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(e.target.value);
    setFilters(prev => ({ ...filters, user: '' }));
  };

  const handleResetFilters = () => {
    setFilters({
      user: '',
      role: '',
      action: '',
      module: '',
      dateFrom: '',
      dateTo: '',
    });
    setSearchQuery('');
  };

  return (
    <AdminLayout title="Audit Logs">
      <p>Audit Logs Page</p>
    </AdminLayout>
  );
};

export default AdminAuditLogs;
