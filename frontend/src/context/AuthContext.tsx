import React, { createContext, useContext, useState, useCallback } from 'react';
import { useDataStore } from './store';
import apiClient from '../utils/api';

const AUTO_LOGOUT_MS = 8 * 60 * 60 * 1000;
const REFRESH_MS = 15 * 60 * 1000;
const ACTIVITY_KEY = 'lastActivityAt'; // shared, so work in one tab keeps the others signed in
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

const lastActivity = () => Number(localStorage.getItem(ACTIVITY_KEY)) || 0;
const recordActivity = () => localStorage.setItem(ACTIVITY_KEY, String(Date.now()));

let ws: WebSocket | null = null;

async function initWS(onNotification: (n: any) => void) {
  try {
    const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? 'http://localhost:5000/api' : '/api');
    const wsBaseUrl = import.meta.env.VITE_WS_BASE_URL || apiBaseUrl.replace(/\/api\/?$/, '');
    const protocol = wsBaseUrl.startsWith('https:') ? 'wss' : wsBaseUrl.startsWith('http:') ? 'ws' : (window.location.protocol === 'https:' ? 'wss' : 'ws');
    const base = wsBaseUrl.startsWith('http') ? wsBaseUrl.replace(/^http/, protocol) : `${protocol}://${window.location.host}`;
    const url = `${base.replace(/\/$/, '')}/ws`;
    ws = new WebSocket(url); // the browser sends the session cookie
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg?.event === 'notification') {
          onNotification(msg.payload);
        } else if (msg?.event === 'screen-capture-request' || msg?.event === 'screen-capture-result') {
          window.dispatchEvent(new CustomEvent(msg.event, { detail: msg.payload }));
        }
      } catch (e) {}
    };
    ws.onclose = () => { ws = null; };
  } catch (e) {
    // ignore
  }
}
import type { User, UserRole } from '../types';

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  hasRole: (role: UserRole) => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    const stored = localStorage.getItem('user');
    localStorage.removeItem('token'); // left over from the old login
    return stored ? JSON.parse(stored) : null;
  });

  const logout = useCallback(() => {
    void apiClient.post('/auth/logout').catch(() => undefined);
    setUser(null);
    localStorage.removeItem('user');
    try { ws?.close(); } catch(e) {}
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    try {
      const response = await apiClient.post('/auth/login', { email: String(email).trim(), password });
      const { user: userData } = response.data || {};
      recordActivity();
      localStorage.setItem('user', JSON.stringify(userData));
      setUser(userData);
    } catch (error) {
      console.error('Login error:', error);
      throw error;
    }
  }, []);

  // Keep the session alive while the person is working, and end it after 8 hours without activity.
  const userId = user?.id;
  React.useEffect(() => {
    if (!userId) return;
    if (!lastActivity()) recordActivity();

    const push = (n: any) => {
      const current = useDataStore.getState().notifications || [];
      useDataStore.getState().setNotifications([n, ...current]);
    };
    let refreshedAt = 0;
    const check = () => {
      if (Date.now() - lastActivity() >= AUTO_LOGOUT_MS) {
        logout();
        return;
      }
      if (lastActivity() > refreshedAt && Date.now() - refreshedAt >= REFRESH_MS) {
        refreshedAt = Date.now();
        apiClient.post('/auth/refresh', {}).catch(() => undefined);
      }
      if (!ws) void initWS(push);
    };

    let recordedAt = 0;
    const onActivity = () => {
      if (Date.now() - recordedAt < 30_000) return;
      // A computer waking from sleep must not count as activity before the check runs.
      if (Date.now() - lastActivity() >= AUTO_LOGOUT_MS) {
        logout();
        return;
      }
      recordedAt = Date.now();
      recordActivity();
    };

    check();
    const id = window.setInterval(check, 60_000);
    ACTIVITY_EVENTS.forEach((name) => window.addEventListener(name, onActivity, { passive: true }));
    return () => {
      window.clearInterval(id);
      ACTIVITY_EVENTS.forEach((name) => window.removeEventListener(name, onActivity));
      try { ws?.close(); } catch (e) {}
      ws = null;
    };
  }, [userId, logout]);

  const hasRole = useCallback((role: UserRole) => {
    return user?.role === role;
  }, [user]);

  return (
    <AuthContext.Provider value={{ user, isAuthenticated: !!user, login, logout, hasRole }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
};
