/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { User } from '@/types';
import { authApi } from '@/services/api';
import { realtimeService } from '@/services/realtimeService';

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (identifier: string, password: string, role?: string, ambulanceId?: string) => Promise<void>;
  logout: () => void;
  updateCurrentUser: (updated: Partial<User>) => void;
  setAuthenticatedSession: (token: string, user: User) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    const storedUser = localStorage.getItem('user');
    if (storedToken && storedUser) {
      try {
        setToken(storedToken);
        setUser(JSON.parse(storedUser));
      } catch {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
      }
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const handleProfileSync = (data: any) => {
      if (!data) return;
      setUser((prev) => {
        if (!prev) return prev;
        const matches =
          (data.driverId && (prev.id === data.driverId || (prev as Record<string, unknown>).driverId === data.driverId)) ||
          (data.id && prev.id === data.id);
        if (matches) {
          const next = {
            ...prev,
            name: data.name || prev.name,
            phone: data.phone || data.mobileNumber || prev.phone,
            avatarUrl: data.avatarUrl !== undefined ? data.avatarUrl : prev.avatarUrl,
            address: data.address || prev.address,
          };
          localStorage.setItem('user', JSON.stringify(next));
          return next;
        }
        return prev;
      });
    };

    realtimeService.subscribe('driver:profile_updated', handleProfileSync);
    return () => {
      realtimeService.unsubscribe('driver:profile_updated', handleProfileSync);
    };
  }, []);

  const login = async (identifier: string, password: string, role?: string, ambulanceId?: string) => {
    const response = await authApi.login({
      email: identifier,
      username: identifier,
      password,
      role,
      ...(ambulanceId ? { ambulanceId } : {}),
    });
    localStorage.setItem('token', response.token);
    localStorage.setItem('user', JSON.stringify(response.user));
    setToken(response.token);
    setUser(response.user);
  };

  const logout = () => {
    authApi.logout();
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setToken(null);
    setUser(null);
  };

  const updateCurrentUser = (updated: Partial<User>) => {
    setUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...updated };
      localStorage.setItem('user', JSON.stringify(next));
      return next;
    });
  };

  const setAuthenticatedSession = (newToken: string, newUser: User) => {
    localStorage.setItem('token', newToken);
    localStorage.setItem('user', JSON.stringify(newUser));
    setToken(newToken);
    setUser(newUser);
  };

  return (
    <AuthContext.Provider value={{ user, token, isLoading, isAuthenticated: !!token && !!user, login, logout, updateCurrentUser, setAuthenticatedSession }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (context === undefined) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
