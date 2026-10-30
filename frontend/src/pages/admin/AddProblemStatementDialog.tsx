import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { ProblemStatement, ProblemStatementInput } from '@/types';
import { Sparkles, PlusCircle, Sliders } from 'lucide-react';

export const DOMAINS = [
  'Smart Transportation & Logistics',
  'Healthcare & MedTech',
  'AI & Machine Learning',
  'IoT & Embedded Systems',
  'Cybersecurity & Blockchain',
  'Web & Mobile Development',
  'All Domains / Open Innovation',
];

interface AddProblemStatementDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (data: ProblemStatementInput) => Promise<void>;
  editingStatement?: ProblemStatement | null;
}

export const AddProblemStatementDialog: React.FC<AddProblemStatementDialogProps> = ({
  open,
  onOpenChange,
  onSave,
  editingStatement,
}) => {
  const [formData, setFormData] = useState<ProblemStatementInput>({
    code: '',
    title: '',
    description: '',
    domain: DOMAINS[0],
    max_limit: 3,
    sponsor: 'Green Corridor Innovation Lab',
    difficulty: 'Intermediate',
    tags: ['Traffic', 'Emergency', 'AI'],
    is_active: true,
  });
  const [tagInput, setTagInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (editingStatement) {
      setFormData({
        code: editingStatement.code,
        title: editingStatement.title,
        description: editingStatement.description,
        domain: editingStatement.domain,
        max_limit: editingStatement.max_limit,
        sponsor: editingStatement.sponsor || '',
        difficulty: editingStatement.difficulty || 'Intermediate',
        tags: editingStatement.tags || [],
        is_active: editingStatement.is_active,
      });
    } else {
      setFormData({
        code: '',
        title: '',
        description: '',
        domain: DOMAINS[0],
        max_limit: 3,
        sponsor: 'Green Corridor Innovation Lab',
        difficulty: 'Intermediate',
        tags: ['Traffic', 'Emergency', 'AI'],
        is_active: true,
      });
    }
    setError('');
  }, [editingStatement, open]);

  const handleAddTag = () => {
    const val = tagInput.trim();
    if (val && !formData.tags?.includes(val)) {
      setFormData((prev) => ({ ...prev, tags: [...(prev.tags || []), val] }));
      setTagInput('');
    }
  };

  const handleRemoveTag = (tag: string) => {
    setFormData((prev) => ({
      ...prev,
      tags: (prev.tags || []).filter((t) => t !== tag),
    }));
  };

  const handleAutofillDummy = () => {
    const randomId = Math.floor(100 + Math.random() * 900);
    setFormData({
      code: `PS-${randomId}`,
      title: 'Automated Green Corridor Priority Queue & Dynamic Signal Optimization',
      description:
        'Develop an adaptive signal clearance model that coordinates upcoming traffic lights for emergency ambulances based on GPS telemetry, traffic density, and priority metrics.',
      domain: 'Smart Transportation & Logistics',
      max_limit: 3,
      sponsor: 'TMC Smart Grid Initiative',
      difficulty: 'Hard',
      tags: ['Green Corridor', 'Signals', 'GPS', 'FastAPI'],
      is_active: true,
    });
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim()) {
      setError('Please provide a problem statement title.');
      return;
    }
    if (!formData.description.trim()) {
      setError('Please provide a problem description.');
      return;
    }
    if (!formData.max_limit || formData.max_limit < 1) {
      setError('Acceptance limit must be at least 1.');
      return;
    }

    setIsSubmitting(true);
    setError('');
    try {
      await onSave(formData);
      onOpenChange(false);
    } catch (err: any) {
      setError(err?.response?.data?.detail || err?.message || 'Failed to save problem statement.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between pr-6">
            <DialogTitle className="text-xl font-bold flex items-center gap-2">
              <PlusCircle className="h-5 w-5 text-indigo-600" />
              {editingStatement ? 'Edit Problem Statement' : 'Add New Problem Statement'}
            </DialogTitle>
            {!editingStatement && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAutofillDummy}
                className="text-xs flex items-center gap-1.5 border-indigo-200 text-indigo-700 hover:bg-indigo-50"
              >
                <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
                Fill Demo Data
              </Button>
            )}
          </div>
          <DialogDescription>
            Admin can set any team acceptance limit for this problem statement (e.g. 1, 2, 3, 5, 10).
            When the configured limit is reached, team selection automatically closes.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <div className="p-3 text-sm rounded-md bg-destructive/15 text-destructive border border-destructive/20">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          {/* Prominent Admin Limit Configurator */}
          <div className="p-3.5 rounded-lg border-2 border-indigo-200 bg-indigo-50/60 dark:bg-indigo-950/40">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <Label htmlFor="ps-limit" className="text-xs font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                  <Sliders className="h-4 w-4 text-indigo-600" />
                  Admin Acceptance Limit (Max Teams Allowed) <span className="text-red-500">*</span>
                </Label>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Set any custom limit for this problem statement (not fixed to 3):
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Input
                  id="ps-limit"
                  type="number"
                  min={1}
                  max={100}
                  value={formData.max_limit}
                  onChange={(e) =>
                    setFormData({ ...formData, max_limit: parseInt(e.target.value) || 1 })
                  }
                  className="w-20 h-9 font-extrabold text-base text-center text-indigo-700 bg-white dark:bg-slate-900 border-indigo-300"
                  required
                />
                <span className="text-xs font-semibold text-muted-foreground">Teams</span>
              </div>
            </div>

            {/* Quick Preset Buttons */}
            <div className="flex items-center gap-1.5 mt-2.5 pt-2 border-t border-indigo-200/60">
              <span className="text-[11px] text-muted-foreground font-medium mr-1">Quick Presets:</span>
              {[1, 2, 3, 4, 5, 8, 10].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setFormData({ ...formData, max_limit: preset })}
                  className={`text-[11px] px-2.5 py-0.5 rounded font-bold border transition-colors ${
                    formData.max_limit === preset
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-indigo-200 hover:bg-indigo-100'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="ps-code" className="text-xs font-semibold">
                Problem Code (Optional)
              </Label>
              <Input
                id="ps-code"
                placeholder="e.g. PS-101"
                value={formData.code || ''}
                onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                className="mt-1"
              />
              <span className="text-[11px] text-muted-foreground">Auto-generated if blank</span>
            </div>

            <div>
              <Label htmlFor="ps-difficulty" className="text-xs font-semibold">
                Difficulty
              </Label>
              <select
                id="ps-difficulty"
                value={formData.difficulty}
                onChange={(e) => setFormData({ ...formData, difficulty: e.target.value })}
                className="w-full mt-1 h-10 px-3 py-2 text-sm rounded-md border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="Beginner">Beginner</option>
                <option value="Intermediate">Intermediate</option>
                <option value="Hard">Hard / Advanced</option>
              </select>
            </div>
          </div>

          <div>
            <Label htmlFor="ps-title" className="text-xs font-semibold">
              Problem Statement Title <span className="text-red-500">*</span>
            </Label>
            <Input
              id="ps-title"
              placeholder="e.g. AI-Powered Patient Triage & Vitals Monitoring"
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              className="mt-1"
              required
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="ps-domain" className="text-xs font-semibold flex items-center gap-1">
                Target Domain <span className="text-red-500">*</span>
              </Label>
              <select
                id="ps-domain"
                value={formData.domain}
                onChange={(e) => setFormData({ ...formData, domain: e.target.value })}
                className="w-full mt-1 h-10 px-3 py-2 text-sm rounded-md border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring font-medium"
              >
                {DOMAINS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <span className="text-[11px] text-muted-foreground">
                Only teams registered in this domain can select it.
              </span>
            </div>

            <div>
              <Label htmlFor="ps-sponsor" className="text-xs font-semibold">
                Sponsor / Department
              </Label>
              <Input
                id="ps-sponsor"
                placeholder="e.g. Traffic Management Corporation"
                value={formData.sponsor || ''}
                onChange={(e) => setFormData({ ...formData, sponsor: e.target.value })}
                className="mt-1"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="ps-desc" className="text-xs font-semibold">
              Description & Detailed Requirements <span className="text-red-500">*</span>
            </Label>
            <Textarea
              id="ps-desc"
              rows={4}
              placeholder="Describe the challenge, real-world context, technical expectations, and expected deliverables..."
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className="mt-1"
              required
            />
          </div>

          <div>
            <Label className="text-xs font-semibold">Tags / Technologies</Label>
            <div className="flex gap-2 mt-1">
              <Input
                placeholder="Add tag (e.g. IoT, GPS, FastAPI)..."
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddTag();
                  }
                }}
              />
              <Button type="button" variant="secondary" onClick={handleAddTag}>
                Add
              </Button>
            </div>
            {formData.tags && formData.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {formData.tags.map((tag) => (
                  <Badge
                    key={tag}
                    variant="outline"
                    className="cursor-pointer hover:bg-destructive/10 text-xs px-2 py-0.5"
                    onClick={() => handleRemoveTag(tag)}
                  >
                    #{tag} &times;
                  </Badge>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 pt-2 border-t">
            <input
              type="checkbox"
              id="ps-active"
              checked={formData.is_active}
              onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
              className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
            />
            <Label htmlFor="ps-active" className="text-sm font-medium cursor-pointer">
              Active and open for team selection
            </Label>
          </div>

          <DialogFooter className="pt-4 border-t">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting} className="bg-indigo-600 hover:bg-indigo-700">
              {isSubmitting ? 'Saving...' : editingStatement ? 'Update Statement' : 'Add Problem Statement'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
