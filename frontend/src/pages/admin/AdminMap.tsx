import React from 'react';
import LiveTracking from '@/pages/LiveTracking';

// AdminMap reuses the full LiveTracking component which already has
// the Leaflet map, route paths, notification center, and ambulance cards.
// It is rendered inside DashboardLayout by the route in App.tsx so we
// strip the outer DashboardLayout wrapper by re-exporting the inner content.
// Since LiveTracking wraps itself in DashboardLayout we simply re-export it
// and the route in App.tsx does NOT add another layout wrapper.
const AdminMap: React.FC = () => <LiveTracking />;

export default AdminMap;
