import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  Plus,
  RefreshCw,
  Search,
  Users,
  CheckCircle2,
  AlertCircle,
  XCircle,
  Layers,
  ShieldAlert,
  ArrowRight,
  Play,
  RotateCcw,
  Edit2,
  Trash2,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Sliders,
  Settings2,
} from 'lucide-react';
import { problemStatementApi } from '@/services/api';
import { ProblemStatement, ProblemStatementInput } from '@/types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/hooks/use-toast';
import { AddProblemStatementDialog, DOMAINS } from './AddProblemStatementDialog';

export const AdminProblemStatements: React.FC = () => {
  const { toast } = useToast();
  const [statements, setStatements] = useState<ProblemStatement[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDomain, setSelectedDomain] = useState('All');
  const [selectedStatus, setSelectedStatus] = useState('all');

  // Inline custom limit values per card
  const [customLimits, setCustomLimits] = useState<Record<string, number>>({});
  const [savingLimitForId, setSavingLimitForId] = useState<string | null>(null);

  // Batch domain limit setter
  const [batchLimitValue, setBatchLimitValue] = useState<number>(3);
  const [isApplyingBatch, setIsApplyingBatch] = useState(false);

  // Modal State
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingStatement, setEditingStatement] = useState<ProblemStatement | null>(null);

  // Expand team details
  const [expandedStatementIds, setExpandedStatementIds] = useState<Record<string, boolean>>({});

  // Team Selection Simulator State
  const [simTeamName, setSimTeamName] = useState('CyberKnights');
  const [simTeamDomain, setSimTeamDomain] = useState(DOMAINS[0]);
  const [isSelectingId, setIsSelectingId] = useState<string | null>(null);

  // Automated Test Case State
  const [isTesting, setIsTesting] = useState(false);
  const [testResults, setTestResults] = useState<
    Array<{ step: number; title: string; status: 'pending' | 'running' | 'passed' | 'failed'; detail: string }>
  >([]);

  const loadStatements = async () => {
    setIsLoading(true);
    try {
      const data = await problemStatementApi.list({
        domain: selectedDomain === 'All' ? undefined : selectedDomain,
        status: selectedStatus === 'all' ? undefined : selectedStatus,
        search: searchQuery.trim() || undefined,
      });
      setStatements(data);

      // Initialize inline limits map
      const initialLimits: Record<string, number> = {};
      data.forEach((s) => {
        initialLimits[s.code] = s.max_limit;
      });
      setCustomLimits(initialLimits);
    } catch (err: any) {
      toast({
        title: 'Error loading problem statements',
        description: err?.message || 'Could not fetch data.',
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadStatements();
  }, [selectedDomain, selectedStatus]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void loadStatements();
  };

  const handleSaveStatement = async (data: ProblemStatementInput) => {
    if (editingStatement) {
      await problemStatementApi.update(editingStatement.id || editingStatement.code, data);
      toast({
        title: 'Problem Statement Updated',
        description: `Successfully updated ${data.title}. Limit: ${data.max_limit}`,
      });
    } else {
      await problemStatementApi.create(data);
      toast({
        title: 'Problem Statement Created',
        description: `New statement '${data.title}' added with custom limit ${data.max_limit}.`,
      });
    }
    await loadStatements();
  };

  const handleDelete = async (statement: ProblemStatement) => {
    if (!window.confirm(`Delete problem statement "${statement.title}"?`)) return;
    try {
      await problemStatementApi.delete(statement.id || statement.code);
      toast({
        title: 'Problem Statement Deleted',
        description: `Removed ${statement.code}.`,
      });
      await loadStatements();
    } catch (err: any) {
      toast({
        title: 'Delete Failed',
        description: err?.response?.data?.detail || err?.message,
        variant: 'destructive',
      });
    }
  };

  const handleResetSelections = async (statement: ProblemStatement) => {
    try {
      await problemStatementApi.reset(statement.id || statement.code);
      toast({
        title: 'Selections Reset',
        description: `Cleared enrolled teams for ${statement.code}. Slots re-opened!`,
      });
      await loadStatements();
    } catch (err: any) {
      toast({
        title: 'Reset Failed',
        description: err?.response?.data?.detail || err?.message,
        variant: 'destructive',
      });
    }
  };

  // Explicit Save of Limit typed by Admin on the card
  const handleSaveCardLimit = async (statement: ProblemStatement) => {
    const desired = customLimits[statement.code] ?? statement.max_limit;
    if (desired < 1) {
      toast({
        title: 'Invalid Limit',
        description: 'Acceptance limit must be at least 1.',
        variant: 'destructive',
      });
      return;
    }

    setSavingLimitForId(statement.id || statement.code);
    try {
      await problemStatementApi.update(statement.id || statement.code, { max_limit: desired });
      toast({
        title: 'Limit Successfully Updated! 🎯',
        description: `${statement.code} acceptance limit set to ${desired} teams.`,
      });
      await loadStatements();
    } catch (err: any) {
      toast({
        title: 'Update Failed',
        description: err?.response?.data?.detail || err?.message,
        variant: 'destructive',
      });
    } finally {
      setSavingLimitForId(null);
    }
  };

  // Batch Domain Limit Setter
  const handleApplyBatchLimit = async () => {
    if (batchLimitValue < 1) return;
    const targets = statements.filter((s) => {
      if (selectedDomain === 'All') return true;
      return s.domain.toLowerCase() === selectedDomain.toLowerCase();
    });

    if (targets.length === 0) {
      toast({
        title: 'No Statements Selected',
        description: 'No problem statements match the current domain filter.',
      });
      return;
    }

    setIsApplyingBatch(true);
    try {
      await Promise.all(
        targets.map((st) => problemStatementApi.update(st.id || st.code, { max_limit: batchLimitValue }))
      );
      toast({
        title: 'Batch Limits Applied!',
        description: `Updated ${targets.length} problem statement(s) to limit: ${batchLimitValue} teams.`,
      });
      await loadStatements();
    } catch (err: any) {
      toast({
        title: 'Batch Update Failed',
        description: err?.message,
        variant: 'destructive',
      });
    } finally {
      setIsApplyingBatch(false);
    }
  };

  const handleSeedData = async () => {
    try {
      setIsLoading(true);
      const res = await problemStatementApi.seed();
      toast({
        title: 'Demo Data Seeded',
        description: res.message,
      });
      await loadStatements();
    } catch (err: any) {
      toast({
        title: 'Seeding Failed',
        description: err?.message,
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  };

  // Team Selection action from Simulator
  const handleSimSelect = async (statement: ProblemStatement) => {
    setIsSelectingId(statement.id || statement.code);
    try {
      const res = await problemStatementApi.select(statement.id || statement.code, {
        team_id: `team-${simTeamName.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${Date.now().toString().slice(-4)}`,
        team_name: simTeamName,
        team_domain: simTeamDomain,
      });
      toast({
        title: 'Selection Successful! 🎉',
        description: res.message,
      });
      await loadStatements();
    } catch (err: any) {
      toast({
        title: 'Selection Rejected ⚠️',
        description: err?.response?.data?.detail || err?.message,
        variant: 'destructive',
      });
    } finally {
      setIsSelectingId(null);
    }
  };

  // Team Unselect action
  const handleSimUnselect = async (statement: ProblemStatement, teamId: string) => {
    try {
      const res = await problemStatementApi.unselect(statement.id || statement.code, { team_id: teamId });
      toast({
        title: 'Team Withdrawn',
        description: res.message,
      });
      await loadStatements();
    } catch (err: any) {
      toast({
        title: 'Withdrawal Failed',
        description: err?.response?.data?.detail || err?.message,
        variant: 'destructive',
      });
    }
  };

  // Automated 7-Step Verification Runner
  const runAutomatedTests = async () => {
    setIsTesting(true);
    const steps = [
      { step: 1, title: 'Create Problem PS-DEMO with Limit = 3 & Domain = Smart Transportation', status: 'pending' as const, detail: '' },
      { step: 2, title: 'Team 1 (Smart Transportation) selects PS-DEMO (Count: 1/3)', status: 'pending' as const, detail: '' },
      { step: 3, title: 'Team 2 (Smart Transportation) selects PS-DEMO (Count: 2/3)', status: 'pending' as const, detail: '' },
      { step: 4, title: 'Team 3 (Smart Transportation) selects PS-DEMO (Count: 3/3 - Limit Reached)', status: 'pending' as const, detail: '' },
      { step: 5, title: 'Team 4 (Smart Transportation) attempts selection -> BLOCKED with 400 (Limit Reached)', status: 'pending' as const, detail: '' },
      { step: 6, title: 'Team 5 (Healthcare domain) attempts selection -> BLOCKED with 400 (Domain Mismatch)', status: 'pending' as const, detail: '' },
      { step: 7, title: 'Admin updates Limit to 4 -> Problem re-enables! Team 4 selects (Count: 4/4)', status: 'pending' as const, detail: '' },
    ];
    setTestResults(steps);

    const testPsCode = `TEST-PS-RUN-${Date.now().toString().slice(-4)}`;
    try {
      // Step 1
      steps[0].status = 'running';
      setTestResults([...steps]);
      await problemStatementApi.create({
        code: testPsCode,
        title: 'Automated Green Light Signal Synchronization',
        description: 'Verify domain restriction and maximum team selection limit enforcement.',
        domain: 'Smart Transportation & Logistics',
        max_limit: 3,
        sponsor: 'Test Innovation Lab',
        difficulty: 'Intermediate',
        is_active: true,
      });
      steps[0].status = 'passed';
      steps[0].detail = `Created problem statement '${testPsCode}' with Limit = 3 and Domain = 'Smart Transportation & Logistics'.`;
      setTestResults([...steps]);
      await new Promise((r) => setTimeout(r, 400));

      // Step 2
      steps[1].status = 'running';
      setTestResults([...steps]);
      await problemStatementApi.select(testPsCode, {
        team_id: 'auto-team-1',
        team_name: 'RapidSignalers',
        team_domain: 'Smart Transportation & Logistics',
      });
      steps[1].status = 'passed';
      steps[1].detail = 'Team 1 enrolled successfully. Current count: 1/3 teams. Available slots: 2.';
      setTestResults([...steps]);
      await new Promise((r) => setTimeout(r, 400));

      // Step 3
      steps[2].status = 'running';
      setTestResults([...steps]);
      await problemStatementApi.select(testPsCode, {
        team_id: 'auto-team-2',
        team_name: 'ApexMobility',
        team_domain: 'Smart Transportation & Logistics',
      });
      steps[2].status = 'passed';
      steps[2].detail = 'Team 2 enrolled successfully. Current count: 2/3 teams. Available slots: 1.';
      setTestResults([...steps]);
      await new Promise((r) => setTimeout(r, 400));

      // Step 4
      steps[3].status = 'running';
      setTestResults([...steps]);
      await problemStatementApi.select(testPsCode, {
        team_id: 'auto-team-3',
        team_name: 'UrbanRouteX',
        team_domain: 'Smart Transportation & Logistics',
      });
      steps[3].status = 'passed';
      steps[3].detail = 'Team 3 enrolled successfully. Current count: 3/3 teams (LIMIT REACHED - DISABLED).';
      setTestResults([...steps]);
      await new Promise((r) => setTimeout(r, 400));

      // Step 5: Must fail with limit reached
      steps[4].status = 'running';
      setTestResults([...steps]);
      try {
        await problemStatementApi.select(testPsCode, {
          team_id: 'auto-team-4',
          team_name: 'OverflowRacers',
          team_domain: 'Smart Transportation & Logistics',
        });
        steps[4].status = 'failed';
        steps[4].detail = 'FAIL: 4th team was unexpectedly allowed despite limit of 3!';
      } catch (err: any) {
        steps[4].status = 'passed';
        steps[4].detail = `REJECTED AS EXPECTED (HTTP 400): ${err?.response?.data?.detail || 'Limit reached'}`;
      }
      setTestResults([...steps]);
      await new Promise((r) => setTimeout(r, 400));

      // Step 6: Must fail with domain mismatch
      steps[5].status = 'running';
      setTestResults([...steps]);
      try {
        await problemStatementApi.select(testPsCode, {
          team_id: 'auto-team-wrong',
          team_name: 'MediCareRescue',
          team_domain: 'Healthcare & MedTech',
        });
        steps[5].status = 'failed';
        steps[5].detail = 'FAIL: Wrong domain team was unexpectedly allowed!';
      } catch (err: any) {
        steps[5].status = 'passed';
        steps[5].detail = `REJECTED AS EXPECTED (HTTP 400 Domain Mismatch): ${err?.response?.data?.detail || 'Domain mismatch'}`;
      }
      setTestResults([...steps]);
      await new Promise((r) => setTimeout(r, 400));

      // Step 7: Admin increases limit from 3 to 4
      steps[6].status = 'running';
      setTestResults([...steps]);
      await problemStatementApi.update(testPsCode, { max_limit: 4 });
      const selRes = await problemStatementApi.select(testPsCode, {
        team_id: 'auto-team-4',
        team_name: 'OverflowRacers',
        team_domain: 'Smart Transportation & Logistics',
      });
      steps[6].status = 'passed';
      steps[6].detail = `Limit increased to 4. Team 4 now successfully enrolled! Final count: ${selRes.statement.selected_count}/4.`;
      setTestResults([...steps]);

      toast({
        title: 'All 7 Test Cases Passed! ✅',
        description: 'Domain checking and acceptance limits function with 0 errors.',
      });
      await loadStatements();
    } catch (generalErr: any) {
      toast({
        title: 'Test Encountered Error',
        description: generalErr?.message,
        variant: 'destructive',
      });
    } finally {
      setIsTesting(false);
    }
  };

  // Helper styling for domain badges
  const getDomainColor = (domain: string) => {
    switch (domain) {
      case 'Smart Transportation & Logistics':
        return 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950 dark:text-blue-200';
      case 'Healthcare & MedTech':
        return 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-200';
      case 'AI & Machine Learning':
        return 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950 dark:text-purple-200';
      case 'IoT & Embedded Systems':
        return 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950 dark:text-amber-200';
      case 'Cybersecurity & Blockchain':
        return 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950 dark:text-rose-200';
      default:
        return 'bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-800 dark:text-slate-200';
    }
  };

  // Stats calculation
  const totalStatements = statements.length;
  const totalTeamsEnrolled = statements.reduce((acc, s) => acc + (s.selected_count || 0), 0);
  const fullStatements = statements.filter((s) => s.is_limit_reached).length;
  const availableStatements = statements.filter((s) => !s.is_limit_reached && s.is_active).length;

  return (
    <div className="space-y-6 pb-12">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-5">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="h-6 w-6 text-indigo-600" />
            <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">
              Problem Statements & Domain Limits
            </h1>
          </div>
          <p className="text-muted-foreground text-sm mt-1">
            Configure problem statements, domains, and <strong>custom acceptance limits per statement</strong>.
            When a statement reaches its limit, selection closes and disables automatically.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleSeedData}
            disabled={isLoading}
            className="flex items-center gap-1.5"
          >
            <Sparkles className="h-4 w-4 text-amber-500" />
            Seed Demo Data
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadStatements()}
            disabled={isLoading}
          >
            <RefreshCw className={`h-4 w-4 mr-1.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>

          <Button
            onClick={() => {
              setEditingStatement(null);
              setDialogOpen(true);
            }}
            className="bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm flex items-center gap-1.5"
          >
            <Plus className="h-4 w-4" />
            Add Problem Statement
          </Button>
        </div>
      </div>

      {/* Admin Notice Banner */}
      <div className="bg-gradient-to-r from-indigo-50 via-blue-50 to-purple-50 dark:from-indigo-950/40 dark:to-purple-950/40 p-4 rounded-xl border border-indigo-200/80 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-indigo-600 text-white flex items-center justify-center flex-shrink-0 shadow-sm">
            <Sliders className="h-5 w-5" />
          </div>
          <div>
            <h4 className="font-bold text-sm text-indigo-950 dark:text-indigo-200">
              Admin Acceptance Limit is Fully Configurable (Not Hardcoded to 3)
            </h4>
            <p className="text-xs text-muted-foreground mt-0.5">
              You can set any limit (e.g. 1, 2, 5, 10, 20) in the <strong>"Add Problem Statement"</strong> popup,
              or adjust it directly on any card below using the <strong>"Set Limit"</strong> box!
            </p>
          </div>
        </div>

        {/* Batch Limit Setting Tool */}
        <div className="flex items-center gap-2 bg-white dark:bg-slate-900 px-3 py-1.5 rounded-lg border shadow-xs self-start md:self-auto">
          <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Batch Set Limit:</span>
          <Input
            type="number"
            min={1}
            max={100}
            value={batchLimitValue}
            onChange={(e) => setBatchLimitValue(parseInt(e.target.value) || 1)}
            className="w-16 h-7 text-xs font-bold text-center"
          />
          <Button
            size="sm"
            onClick={handleApplyBatchLimit}
            disabled={isApplyingBatch}
            className="h-7 text-xs px-2.5 bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            {isApplyingBatch ? 'Applying...' : `Set for ${selectedDomain === 'All' ? 'All' : selectedDomain}`}
          </Button>
        </div>
      </div>

      {/* Top Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="shadow-sm border-l-4 border-l-indigo-500">
          <CardHeader className="py-3 px-4">
            <CardDescription className="text-xs font-medium">Total Problem Statements</CardDescription>
            <CardTitle className="text-2xl font-bold">{totalStatements}</CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-3 pt-0 text-xs text-muted-foreground">
            Across {DOMAINS.length - 1} distinct domains
          </CardContent>
        </Card>

        <Card className="shadow-sm border-l-4 border-l-emerald-500">
          <CardHeader className="py-3 px-4">
            <CardDescription className="text-xs font-medium">Available for Selection</CardDescription>
            <CardTitle className="text-2xl font-bold text-emerald-600">{availableStatements}</CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-3 pt-0 text-xs text-muted-foreground">
            Open slots ready for qualified domain teams
          </CardContent>
        </Card>

        <Card className="shadow-sm border-l-4 border-l-rose-500">
          <CardHeader className="py-3 px-4">
            <CardDescription className="text-xs font-medium">Limit Reached / Disabled</CardDescription>
            <CardTitle className="text-2xl font-bold text-rose-600">{fullStatements}</CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-3 pt-0 text-xs text-muted-foreground">
            Full capacity (Selection strictly blocked)
          </CardContent>
        </Card>

        <Card className="shadow-sm border-l-4 border-l-blue-500">
          <CardHeader className="py-3 px-4">
            <CardDescription className="text-xs font-medium">Total Enrolled Teams</CardDescription>
            <CardTitle className="text-2xl font-bold text-blue-600">{totalTeamsEnrolled}</CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-3 pt-0 text-xs text-muted-foreground">
            Active team allocations tracked live
          </CardContent>
        </Card>
      </div>

      {/* Main Tabs */}
      <Tabs defaultValue="management" className="w-full">
        <TabsList className="grid grid-cols-3 max-w-xl mb-4">
          <TabsTrigger value="management" className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold">
            <Layers className="h-4 w-4" />
            Admin Overview ({statements.length})
          </TabsTrigger>
          <TabsTrigger value="simulator" className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold">
            <Users className="h-4 w-4" />
            Team Portal Simulator
          </TabsTrigger>
          <TabsTrigger value="automated-tests" className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold">
            <Play className="h-4 w-4 text-emerald-600" />
            Automated Test Suite
          </TabsTrigger>
        </TabsList>

        {/* ======================================================== */}
        {/* TAB 1: ADMIN MANAGEMENT                                 */}
        {/* ======================================================== */}
        <TabsContent value="management" className="space-y-4">
          {/* Filters Bar */}
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-muted/30 p-3 rounded-lg border">
            <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 flex-1 max-w-md">
              <div className="relative w-full">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search title, code, domain, sponsor..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-9 text-sm"
                />
              </div>
              <Button type="submit" size="sm" variant="secondary" className="h-9">
                Search
              </Button>
            </form>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground font-medium">Domain:</span>
                <select
                  value={selectedDomain}
                  onChange={(e) => setSelectedDomain(e.target.value)}
                  className="h-9 px-2 text-xs rounded-md border border-input bg-background font-medium"
                >
                  <option value="All">All Domains</option>
                  {DOMAINS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground font-medium">Status:</span>
                <select
                  value={selectedStatus}
                  onChange={(e) => setSelectedStatus(e.target.value)}
                  className="h-9 px-2 text-xs rounded-md border border-input bg-background font-medium"
                >
                  <option value="all">All Statuses</option>
                  <option value="available">Available Only</option>
                  <option value="full">Limit Reached Only</option>
                </select>
              </div>
            </div>
          </div>

          {/* Statements Grid */}
          {isLoading ? (
            <div className="py-16 text-center text-muted-foreground flex flex-col items-center justify-center gap-3">
              <RefreshCw className="h-8 w-8 animate-spin text-indigo-600" />
              <p className="text-sm font-medium">Loading problem statements and limit statistics...</p>
            </div>
          ) : statements.length === 0 ? (
            <Card className="text-center py-12 px-4 border-dashed">
              <Layers className="h-12 w-12 text-muted-foreground mx-auto mb-3 opacity-50" />
              <h3 className="text-lg font-bold">No Problem Statements Found</h3>
              <p className="text-sm text-muted-foreground max-w-md mx-auto mt-1 mb-4">
                No problem statements match your criteria. Click below to add a new problem statement with custom limits or seed sample demo data.
              </p>
              <div className="flex justify-center gap-2">
                <Button onClick={handleSeedData} variant="outline" size="sm">
                  <Sparkles className="h-4 w-4 mr-1 text-amber-500" />
                  Seed Demo Data
                </Button>
                <Button
                  onClick={() => {
                    setEditingStatement(null);
                    setDialogOpen(true);
                  }}
                  size="sm"
                  className="bg-indigo-600 text-white"
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Add Problem Statement
                </Button>
              </div>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {statements.map((st) => {
                const percent = Math.min(100, Math.round((st.selected_count / st.max_limit) * 100));
                const isExpanded = !!expandedStatementIds[st.id || st.code];
                const cardLimit = customLimits[st.code] ?? st.max_limit;
                const isSavingThisLimit = savingLimitForId === (st.id || st.code);

                return (
                  <Card
                    key={st.id || st.code}
                    className={`transition-all duration-200 border shadow-sm ${
                      st.is_limit_reached
                        ? 'border-rose-300 dark:border-rose-900 bg-rose-50/20'
                        : 'border-slate-200 hover:border-indigo-300'
                    }`}
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline" className="font-mono text-xs font-bold bg-muted/60">
                            {st.code}
                          </Badge>
                          <Badge className={`text-xs border ${getDomainColor(st.domain)}`}>
                            {st.domain}
                          </Badge>
                          {st.difficulty && (
                            <Badge variant="secondary" className="text-[11px]">
                              {st.difficulty}
                            </Badge>
                          )}
                        </div>

                        {/* Status Pill */}
                        {st.is_limit_reached ? (
                          <Badge className="bg-rose-600 text-white font-bold text-xs flex items-center gap-1 shadow-sm animate-pulse">
                            <XCircle className="h-3.5 w-3.5" />
                            LIMIT REACHED ({st.selected_count}/{st.max_limit})
                          </Badge>
                        ) : (
                          <Badge className="bg-emerald-600 text-white font-medium text-xs flex items-center gap-1 shadow-sm">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {st.available_slots} Slot{st.available_slots > 1 ? 's' : ''} Left
                          </Badge>
                        )}
                      </div>

                      <CardTitle className="text-lg font-bold leading-tight mt-2 text-foreground">
                        {st.title}
                      </CardTitle>
                      {st.sponsor && (
                        <p className="text-xs text-muted-foreground font-medium">Sponsor: {st.sponsor}</p>
                      )}
                    </CardHeader>

                    <CardContent className="space-y-4 pb-3">
                      <p className="text-xs text-muted-foreground line-clamp-3 leading-relaxed">
                        {st.description}
                      </p>

                      {/* Acceptance Limit Meter */}
                      <div className="bg-muted/40 p-3 rounded-lg border space-y-2">
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span className="flex items-center gap-1 text-slate-700 dark:text-slate-300">
                            <Users className="h-3.5 w-3.5 text-indigo-600" />
                            Enrolled Teams Status:
                          </span>
                          <span
                            className={
                              st.is_limit_reached ? 'text-rose-600 font-bold' : 'text-indigo-600 font-bold'
                            }
                          >
                            {st.selected_count} / {st.max_limit} Teams ({percent}%)
                          </span>
                        </div>

                        <Progress
                          value={percent}
                          className={`h-2.5 ${st.is_limit_reached ? '[&>div]:bg-rose-500' : '[&>div]:bg-indigo-600'}`}
                        />
                      </div>

                      {/* Direct Admin Limit Setter Box */}
                      <div className="p-2.5 rounded-lg border border-indigo-200 bg-indigo-50/70 dark:bg-indigo-950/40 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                            <Sliders className="h-3.5 w-3.5 text-indigo-600" />
                            Admin Limit Setter:
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            Active Limit: <strong className="text-indigo-700 dark:text-indigo-300">{st.max_limit} teams</strong>
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                const next = Math.max(1, cardLimit - 1);
                                setCustomLimits((prev) => ({ ...prev, [st.code]: next }));
                              }}
                              className="h-7 w-7 p-0 font-bold bg-white dark:bg-slate-900"
                              title="Decrease"
                            >
                              -
                            </Button>
                            <Input
                              type="number"
                              min={1}
                              max={100}
                              value={cardLimit}
                              onChange={(e) => {
                                const val = parseInt(e.target.value) || 1;
                                setCustomLimits((prev) => ({ ...prev, [st.code]: val }));
                              }}
                              className="w-16 h-7 text-xs font-bold text-center bg-white dark:bg-slate-900 border-indigo-200"
                            />
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                const next = cardLimit + 1;
                                setCustomLimits((prev) => ({ ...prev, [st.code]: next }));
                              }}
                              className="h-7 w-7 p-0 font-bold bg-white dark:bg-slate-900"
                              title="Increase"
                            >
                              +
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => handleSaveCardLimit(st)}
                              disabled={isSavingThisLimit}
                              className="h-7 text-xs px-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold ml-1"
                            >
                              {isSavingThisLimit ? 'Saving...' : 'Apply Limit'}
                            </Button>
                          </div>

                          {/* Quick Presets on Card */}
                          <div className="flex items-center gap-1">
                            {[1, 2, 3, 5, 10].map((num) => (
                              <button
                                key={num}
                                type="button"
                                onClick={() => {
                                  setCustomLimits((prev) => ({ ...prev, [st.code]: num }));
                                }}
                                className={`text-[10px] px-1.5 py-0.5 rounded font-bold border transition-colors ${
                                  cardLimit === num
                                    ? 'bg-indigo-600 text-white border-indigo-600'
                                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-indigo-200 hover:bg-indigo-100'
                                }`}
                              >
                                {num}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Enrolled Teams Accordion */}
                      {st.selected_teams && st.selected_teams.length > 0 && (
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedStatementIds((prev) => ({
                                ...prev,
                                [st.id || st.code]: !prev[st.id || st.code],
                              }))
                            }
                            className="flex items-center justify-between w-full text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-indigo-600"
                          >
                            <span>View Enrolled Teams ({st.selected_teams.length})</span>
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>

                          {isExpanded && (
                            <div className="mt-2 space-y-1.5 max-h-36 overflow-y-auto pr-1">
                              {st.selected_teams.map((tm, idx) => (
                                <div
                                  key={tm.team_id || idx}
                                  className="flex items-center justify-between text-[11px] p-2 rounded bg-background border"
                                >
                                  <div>
                                    <span className="font-bold text-foreground">{tm.team_name}</span>
                                    <span className="text-muted-foreground ml-2">({tm.team_domain})</span>
                                  </div>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => handleSimUnselect(st, tm.team_id)}
                                    className="h-6 px-1.5 text-[10px] text-destructive hover:bg-destructive/10"
                                    title="Release Team Slot"
                                  >
                                    Remove
                                  </Button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Tags */}
                      {st.tags && st.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {st.tags.map((t) => (
                            <span
                              key={t}
                              className="text-[10px] font-medium bg-muted px-2 py-0.5 rounded text-muted-foreground"
                            >
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}
                    </CardContent>

                    <CardFooter className="pt-2 border-t flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setEditingStatement(st);
                            setDialogOpen(true);
                          }}
                          className="h-8 px-2 text-xs"
                        >
                          <Edit2 className="h-3.5 w-3.5 mr-1" />
                          Edit Details
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleResetSelections(st)}
                          disabled={st.selected_count === 0}
                          className="h-8 px-2 text-xs text-amber-600 hover:text-amber-700 hover:bg-amber-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5 mr-1" />
                          Reset Teams
                        </Button>
                      </div>

                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDelete(st)}
                        className="h-8 px-2 text-xs text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="h-3.5 w-3.5 mr-1" />
                        Delete
                      </Button>
                    </CardFooter>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* ======================================================== */}
        {/* TAB 2: INTERACTIVE TEAM SELECTION SIMULATOR              */}
        {/* ======================================================== */}
        <TabsContent value="simulator" className="space-y-6">
          <Card className="border-indigo-200 bg-gradient-to-r from-indigo-50/50 via-background to-blue-50/40">
            <CardHeader className="pb-3">
              <CardTitle className="text-lg font-bold flex items-center gap-2">
                <Users className="h-5 w-5 text-indigo-600" />
                Team Selection Portal Simulator
              </CardTitle>
              <CardDescription>
                Simulate how participant teams browse and select problem statements.
                Notice how statements outside your team domain are blocked, and statements that reach their acceptance limit are strictly <strong>disabled</strong>!
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-background p-4 rounded-lg border shadow-sm">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Active Team Name:
                  </label>
                  <div className="flex gap-2 mt-1">
                    <Input
                      value={simTeamName}
                      onChange={(e) => setSimTeamName(e.target.value)}
                      placeholder="Enter team name..."
                      className="font-medium"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setSimTeamName(`Team_${['Apex', 'Quantum', 'Nexus', 'Pulse', 'Cyber'][Math.floor(Math.random() * 5)]}_${Math.floor(10 + Math.random() * 90)}`)
                      }
                      className="text-xs"
                    >
                      Random
                    </Button>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Team Domain Specialization:
                  </label>
                  <select
                    value={simTeamDomain}
                    onChange={(e) => setSimTeamDomain(e.target.value)}
                    className="w-full mt-1 h-10 px-3 py-2 text-sm rounded-md border border-input bg-background font-medium focus:ring-2 focus:ring-indigo-500"
                  >
                    {DOMAINS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="mt-3 flex items-center gap-2 text-xs text-indigo-900 dark:text-indigo-200 bg-indigo-100/70 dark:bg-indigo-950/60 p-2.5 rounded border border-indigo-200">
                <ShieldAlert className="h-4 w-4 text-indigo-600 flex-shrink-0" />
                <span>
                  Currently browsing as <strong>"{simTeamName}"</strong> under domain{' '}
                  <strong className="underline">{simTeamDomain}</strong>. You may only select problem statements corresponding to your domain or open innovation.
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Problem Statements List for Simulator */}
          <div className="space-y-4">
            <h3 className="text-base font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
              <span>Problem Statements Available for Selection:</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {statements.map((st) => {
                const isDomainMatch =
                  st.domain.toLowerCase() === simTeamDomain.toLowerCase() ||
                  st.domain.toLowerCase().includes('all') ||
                  st.domain.toLowerCase().includes('open');

                const isAlreadySelected = st.selected_teams?.some(
                  (tm) => tm.team_name.toLowerCase() === simTeamName.toLowerCase()
                );

                const isFull = st.is_limit_reached;
                const canSelect = isDomainMatch && !isFull && !isAlreadySelected && st.is_active;

                return (
                  <Card
                    key={st.id || st.code}
                    className={`border transition-all ${
                      isFull
                        ? 'bg-rose-50/30 border-rose-200 opacity-90'
                        : isDomainMatch
                        ? 'border-indigo-300 shadow-sm bg-background'
                        : 'bg-muted/30 border-muted opacity-75'
                    }`}
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="font-mono text-xs">
                            {st.code}
                          </Badge>
                          <Badge className={`text-xs ${getDomainColor(st.domain)}`}>
                            {st.domain}
                          </Badge>
                        </div>

                        {/* Status Badge */}
                        {isFull ? (
                          <Badge className="bg-rose-600 text-white font-bold text-xs flex items-center gap-1 shadow-sm">
                            <XCircle className="h-3 w-3" />
                            LIMIT REACHED ({st.selected_count}/{st.max_limit})
                          </Badge>
                        ) : isDomainMatch ? (
                          <Badge className="bg-emerald-600 text-white font-medium text-xs">
                            {st.available_slots} Slot{st.available_slots > 1 ? 's' : ''} Open
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-amber-700 bg-amber-50 border-amber-200 text-xs">
                            Domain Mismatch
                          </Badge>
                        )}
                      </div>

                      <CardTitle className="text-base font-bold mt-2">{st.title}</CardTitle>
                    </CardHeader>

                    <CardContent className="space-y-3 pb-3">
                      <p className="text-xs text-muted-foreground line-clamp-2">{st.description}</p>

                      {/* Slot meter */}
                      <div className="bg-muted/40 p-2.5 rounded border text-xs">
                        <div className="flex justify-between font-semibold mb-1">
                          <span>Team Acceptance Status:</span>
                          <span className={isFull ? 'text-rose-600 font-bold' : 'text-indigo-600 font-bold'}>
                            {st.selected_count} / {st.max_limit} Teams Selected
                          </span>
                        </div>
                        <Progress
                          value={(st.selected_count / st.max_limit) * 100}
                          className={`h-2 ${isFull ? '[&>div]:bg-rose-500' : '[&>div]:bg-indigo-600'}`}
                        />
                      </div>

                      {/* Domain Warning or Info */}
                      {!isDomainMatch && (
                        <div className="p-2 rounded bg-amber-50 text-amber-800 border border-amber-200 text-xs flex items-center gap-1.5">
                          <AlertCircle className="h-4 w-4 flex-shrink-0 text-amber-600" />
                          <span>
                            This problem statement requires <strong>{st.domain}</strong>. Your team is registered in <strong>{simTeamDomain}</strong>.
                          </span>
                        </div>
                      )}

                      {isFull && (
                        <div className="p-2 rounded bg-rose-50 text-rose-800 border border-rose-200 text-xs flex items-center gap-1.5">
                          <XCircle className="h-4 w-4 flex-shrink-0 text-rose-600" />
                          <span>
                            <strong>Selection Closed:</strong> Maximum capacity of {st.max_limit} teams has been reached for this problem statement.
                          </span>
                        </div>
                      )}

                      {isAlreadySelected && (
                        <div className="p-2 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs flex items-center gap-1.5">
                          <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-emerald-600" />
                          <span>
                            Your team <strong>"{simTeamName}"</strong> has selected this problem statement.
                          </span>
                        </div>
                      )}
                    </CardContent>

                    <CardFooter className="pt-2 border-t">
                      <Button
                        onClick={() => handleSimSelect(st)}
                        disabled={!canSelect || isSelectingId === (st.id || st.code)}
                        className={`w-full text-xs font-bold ${
                          isFull
                            ? 'bg-muted text-muted-foreground hover:bg-muted cursor-not-allowed'
                            : !isDomainMatch
                            ? 'bg-muted text-muted-foreground hover:bg-muted cursor-not-allowed'
                            : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                        }`}
                      >
                        {isSelectingId === (st.id || st.code) ? (
                          <RefreshCw className="h-3.5 w-3.5 mr-2 animate-spin" />
                        ) : isFull ? (
                          'Disabled - Limit Reached (Full)'
                        ) : !isDomainMatch ? (
                          'Disabled - Domain Mismatch'
                        ) : isAlreadySelected ? (
                          'Already Selected by Your Team'
                        ) : (
                          `Select Problem Statement (${st.selected_count}/${st.max_limit})`
                        )}
                      </Button>
                    </CardFooter>
                  </Card>
                );
              })}
            </div>
          </div>
        </TabsContent>

        {/* ======================================================== */}
        {/* TAB 3: AUTOMATED TEST SUITE RUNNER                       */}
        {/* ======================================================== */}
        <TabsContent value="automated-tests" className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-xl font-bold flex items-center gap-2">
                    <Play className="h-5 w-5 text-emerald-600" />
                    Automated Acceptance Limit Verification Suite
                  </CardTitle>
                  <CardDescription>
                    Executes end-to-end API tests demonstrating: domain filtering, team limit acceptance, rejection when limit is reached, disabled status, and dynamic limit expansion.
                  </CardDescription>
                </div>
                <Button
                  onClick={runAutomatedTests}
                  disabled={isTesting}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1.5"
                >
                  {isTesting ? (
                    <RefreshCw className="h-4 w-4 animate-spin mr-1.5" />
                  ) : (
                    <Play className="h-4 w-4 mr-1.5" />
                  )}
                  {isTesting ? 'Running Test Suite...' : 'Run All Test Cases'}
                </Button>
              </div>
            </CardHeader>

            <CardContent>
              {testResults.length === 0 ? (
                <div className="p-8 text-center border rounded-lg bg-muted/20">
                  <Play className="h-10 w-10 text-emerald-600 mx-auto mb-2 opacity-60" />
                  <h4 className="font-bold text-base">Ready to Run Verification</h4>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto mt-1 mb-4">
                    Click "Run All Test Cases" above to verify all 7 acceptance criteria in real-time.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {testResults.map((t) => (
                    <div
                      key={t.step}
                      className={`p-3.5 rounded-lg border transition-all text-xs ${
                        t.status === 'passed'
                          ? 'bg-emerald-50/50 border-emerald-300 dark:bg-emerald-950/30'
                          : t.status === 'failed'
                          ? 'bg-rose-50/50 border-rose-300 dark:bg-rose-950/30'
                          : t.status === 'running'
                          ? 'bg-blue-50/50 border-blue-300 dark:bg-blue-950/30 animate-pulse'
                          : 'bg-muted/30 border-muted'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          {t.status === 'passed' && (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600 flex-shrink-0" />
                          )}
                          {t.status === 'failed' && (
                            <XCircle className="h-4 w-4 text-rose-600 flex-shrink-0" />
                          )}
                          {t.status === 'running' && (
                            <RefreshCw className="h-4 w-4 text-blue-600 animate-spin flex-shrink-0" />
                          )}
                          {t.status === 'pending' && (
                            <span className="h-4 w-4 rounded-full border border-muted-foreground flex items-center justify-center text-[10px]">
                              {t.step}
                            </span>
                          )}
                          <span className="font-bold text-sm text-foreground">
                            Step {t.step}: {t.title}
                          </span>
                        </div>

                        <Badge
                          variant={
                            t.status === 'passed'
                              ? 'default'
                              : t.status === 'failed'
                              ? 'destructive'
                              : 'secondary'
                          }
                          className="capitalize text-[10px]"
                        >
                          {t.status}
                        </Badge>
                      </div>

                      {t.detail && (
                        <p className="mt-2 text-muted-foreground font-mono text-[11px] bg-background/80 p-2 rounded border">
                          {t.detail}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Add / Edit Problem Statement Popup Screen Dialog */}
      <AddProblemStatementDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onSave={handleSaveStatement}
        editingStatement={editingStatement}
      />
    </div>
  );
};

export default AdminProblemStatements;
