import React, { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/contexts/AuthContext';

interface ModificationDialogProps {
  children: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onConfirm: (reason: string) => void;
}

export const ModificationDialog: React.FC<ModificationDialogProps> = ({ 
  children, 
  title, 
  description, 
  actionLabel = "Confirm Changes",
  onConfirm 
}) => {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const { user } = useAuth();

  const handleConfirm = () => {
    if (!reason.trim()) return;
    onConfirm(reason);
    setReason('');
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {children}
      </DialogTrigger>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-4">
          <div className="space-y-2">
            <Label htmlFor="officer">Approving Officer</Label>
            <div className="p-2 bg-gray-100 rounded text-sm font-medium text-gray-700">
              {user?.name || 'Unknown Officer'}
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="reason">Reason for Modification <span className="text-red-500">*</span></Label>
            <Textarea 
              id="reason" 
              placeholder="Please provide a detailed reason for this change..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="col-span-3"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button onClick={handleConfirm} disabled={!reason.trim()}>{actionLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

