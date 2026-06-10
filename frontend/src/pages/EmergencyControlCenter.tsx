/**
 * Emergency Control Center Page
 * 
 * Admin page for controlling traffic signals and monitoring ambulances.
 * Combines Junction Control and Ambulance Tracker components.
 */

import React, { useState } from 'react';
import AdminLayout from '@/components/AdminLayout';
import JunctionControl from '@/components/JunctionControl';
import AmbulanceTracker from '@/components/AmbulanceTracker';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Radio, Ambulance } from 'lucide-react';

const EmergencyControlCenter: React.FC = () => {
  const [activeTab, setActiveTab] = useState('junctions');

  return (
    <AdminLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            Emergency Control Center
          </h1>
          <p className="text-muted-foreground">
            Control traffic signals and monitor ambulance locations in real-time
          </p>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="grid w-full max-w-md grid-cols-2">
            <TabsTrigger value="junctions" className="flex items-center gap-2">
              <Radio className="h-4 w-4" />
              Traffic Signals
            </TabsTrigger>
            <TabsTrigger value="tracking" className="flex items-center gap-2">
              <Ambulance className="h-4 w-4" />
              Ambulance Tracking
            </TabsTrigger>
          </TabsList>

          <TabsContent value="junctions" className="mt-6">
            <JunctionControl />
          </TabsContent>

          <TabsContent value="tracking" className="mt-6">
            <AmbulanceTracker />
          </TabsContent>
        </Tabs>
      </div>
    </AdminLayout>
  );
};

export default EmergencyControlCenter;
