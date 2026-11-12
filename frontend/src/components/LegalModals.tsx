import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ShieldCheck, FileText } from 'lucide-react';

interface LegalModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PrivacyPolicyModal: React.FC<LegalModalProps> = ({ isOpen, onClose }) => {
  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[85vh] p-0 flex flex-col">
        <DialogHeader className="p-6 pb-2 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2 text-emerald-600">
            <ShieldCheck className="h-5 w-5" />
            <span className="text-xs font-semibold tracking-wider uppercase">Compliance & Privacy</span>
          </div>
          <DialogTitle className="text-xl font-bold text-slate-900 dark:text-slate-100">
            PulseCorridorex Privacy Policy
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Effective Date: November 2026 · Compliant with the Digital Personal Data Protection (DPDP) Act, 2023 (India)
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="p-6 flex-1 text-sm text-slate-600 dark:text-slate-300 space-y-4">
          <div className="space-y-4 leading-relaxed pr-2">
            <section>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1">1. Scope and Purpose</h3>
              <p>
                PulseCorridorex operates an intelligent emergency preemption network connecting municipal traffic signals, emergency medical ambulances, hospital trauma departments, and municipal Traffic Management Centers (TMC). This policy outlines how emergency telemetry, location streams, and authorized user credentials are collected and protected.
              </p>
            </section>

            <section>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1">2. Data We Process</h3>
              <ul className="list-disc pl-5 space-y-1 text-xs">
                <li><strong>Emergency Telematics:</strong> Real-time GPS coordinates, vehicle speed, bearing, and distance-to-junction indicators during active emergency response runs.</li>
                <li><strong>Operator & Driver Identity:</strong> Name, official municipal driver license ID, ambulance unit registration, contact phone, and assigned hospital affiliation.</li>
                <li><strong>Audit & Security Trails:</strong> Cryptographic session tokens, timestamps of signal preemption triggers, hardware acknowledgement receipts, and emergency logs.</li>
              </ul>
            </section>

            <section>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1">3. Lawful Basis & DPDP Compliance</h3>
              <p className="text-xs">
                In compliance with the Digital Personal Data Protection Act (DPDP Act, 2023), telemetry and personal data are strictly processed for medical emergency response, life-safety operations, and authorized municipal transit coordination. We do not sell, monetize, or commercialize telemetry data to any third party.
              </p>
            </section>

            <section>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1">4. Data Retention & Security</h3>
              <p className="text-xs">
                High-frequency GPS location pings are retained for the duration of the active emergency trip plus standard post-incident operational analysis (up to 90 days), after which telemetry is irreversibly aggregated for traffic timing optimization. All data is encrypted in transit using TLS 1.3 / HTTPS and stored in role-segregated databases.
              </p>
            </section>

            <section>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1">5. Contact Data Protection Officer</h3>
              <p className="text-xs">
                For inquiries regarding data protection, access requests, or regulatory disclosures, contact: <span className="font-mono text-emerald-600">privacy@greencorridor.org</span>.
              </p>
            </section>
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
};

export const TermsOfServiceModal: React.FC<LegalModalProps> = ({ isOpen, onClose }) => {
  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[85vh] p-0 flex flex-col">
        <DialogHeader className="p-6 pb-2 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2 text-blue-600">
            <FileText className="h-5 w-5" />
            <span className="text-xs font-semibold tracking-wider uppercase">Operational Terms</span>
          </div>
          <DialogTitle className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Terms of Service & Operational Protocols
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            PulseCorridorex Smart Emergency Traffic Network
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="p-6 flex-1 text-sm text-slate-600 dark:text-slate-300 space-y-4">
          <div className="space-y-4 leading-relaxed pr-2">
            <section>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1">1. Authorized Operational Use</h3>
              <p className="text-xs">
                Access to PulseCorridorex priority controls, signal preemption dispatch, and driver mobile tools is restricted strictly to authorized emergency vehicle operators, certified municipal TMC supervisors, and registered hospital medical officers. Unauthorized access or falsified emergency activations are subject to legal sanctions under municipal transit laws.
              </p>
            </section>

            <section>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1">2. Signal Preemption & Driver Responsibility</h3>
              <p className="text-xs">
                While the PulseCorridorex system automatically stages green light preemption at municipal intersections, drivers remain legally responsible for exercising due care, verifying cross-traffic clearance, and complying with road safety regulations before entering any intersection.
              </p>
            </section>

            <section>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1">3. Fail-Safe Operations</h3>
              <p className="text-xs">
                In the event of hardware communication latency, network disconnect, or signal controller non-responsiveness, traffic controllers automatically revert to standard municipal fail-safe cycle timings.
              </p>
            </section>

            <section>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1">4. Intellectual Property</h3>
              <p className="text-xs">
                All software algorithms, user interface elements, branding, and PulseCorridorex trademarks are proprietary and protected under applicable intellectual property laws.
              </p>
            </section>
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
};

