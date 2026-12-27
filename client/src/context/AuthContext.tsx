import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiRequest, setAuthToken } from '../lib/api';
import type { User } from '../types';
import { useI18n } from '../i18n';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  isOwner: boolean;
  isDriver: boolean;
  login: (username: string, password: string, expectedRole?: 'owner' | 'driver1' | 'driver2') => Promise<User>;
  setSession: (token: string, user: User) => void;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const { setLang } = useI18n();

  const refreshUser = useCallback(async () => {
    try {
      const res = await apiRequest<{ user: User }>('/api/auth/me');
      setUser(res.user);
      if (res.user?.preferredLanguage && !localStorage.getItem('brlt_lang')) {
        setLang(res.user.preferredLanguage);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [setLang]);

  useEffect(() => {
    refreshUser();
    const handler = () => setUser(null);
    window.addEventListener('brlt:unauthorized', handler);
    return () => window.removeEventListener('brlt:unauthorized', handler);
  }, [refreshUser]);

  const setSession = useCallback(
    (token: string, nextUser: User) => {
      setAuthToken(token);
      setUser(nextUser);
      if (nextUser.preferredLanguage) {
        setLang(nextUser.preferredLanguage);
      }
    },
    [setLang]
  );

  const login = async (
    username: string,
    password: string,
    expectedRole?: 'owner' | 'driver1' | 'driver2'
  ) => {
    const res = await apiRequest<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password, expectedRole }),
    });
    setSession(res.token, res.user);
    return res.user;
  };

  const logout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isOwner: user?.role === 'owner',
        isDriver: user?.role === 'driver',
        login,
        setSession,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
