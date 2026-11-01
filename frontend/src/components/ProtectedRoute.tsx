import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { UserRole } from '@/types';
import { ForcePasswordChange } from './ForcePasswordChange';

interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedRoles?: UserRole[];
}

const isTmcRole = (role: string) =>
  role === 'tmc' || role === 'tmc-operator' || role === 'tmc-supervisor';

export const getDashboardPath = (role: string): string => {
  if (role === 'admin') return '/admin';
  if (role === 'driver') return '/driver';
  if (role === 'medical-officer') return '/medical-officer';
  if (isTmcRole(role)) return '/tmc';
  return '/';
};

const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children, allowedRoles }) => {
  const { isAuthenticated, isLoading, user } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (allowedRoles && user) {
    const userRole = user.role;
    const allowed =
      allowedRoles.includes(userRole) ||
      (allowedRoles.includes('tmc' as UserRole) && isTmcRole(userRole));

    if (!allowed) {
      return <Navigate to={getDashboardPath(userRole)} replace />;
    }
    
    if (user.mustChangePassword) {
      return <ForcePasswordChange />;
    }
  }

  return <>{children}</>;
};

export default ProtectedRoute;
