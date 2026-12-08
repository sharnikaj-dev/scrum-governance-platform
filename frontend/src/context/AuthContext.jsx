import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, getStoredToken } from '../api/client.js';

const AuthContext = createContext(null);
const TOKEN_KEY = 'scrum_governance_token';
const USER_KEY = 'scrum_governance_user';

function readUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || 'null');
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => getStoredToken());
  const [user, setUser] = useState(() => readUser());
  const [booting, setBooting] = useState(Boolean(getStoredToken()));

  const persist = useCallback((nextToken, nextUser) => {
    if (nextToken) localStorage.setItem(TOKEN_KEY, nextToken);
    else localStorage.removeItem(TOKEN_KEY);
    if (nextUser) localStorage.setItem(USER_KEY, JSON.stringify(nextUser));
    else localStorage.removeItem(USER_KEY);
    setToken(nextToken);
    setUser(nextUser);
  }, []);

  const logout = useCallback(() => persist(null, null), [persist]);

  useEffect(() => {
    let cancelled = false;
    if (!token) {
      setBooting(false);
      return undefined;
    }
    api
      .get('/auth/me', token)
      .then((me) => {
        if (!cancelled) {
          setUser(me);
          localStorage.setItem(USER_KEY, JSON.stringify(me));
        }
      })
      .catch(() => {
        if (!cancelled) persist(null, null);
      })
      .finally(() => {
        if (!cancelled) setBooting(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = useCallback(
    async (email, password) => {
      const result = await api.post('/auth/login', { email, password });
      persist(result.token, result.user);
      return result.user;
    },
    [persist],
  );

  const demoLogin = useCallback(
    async (role) => {
      const result = await api.post('/auth/demo-login', { role });
      persist(result.token, result.user);
      return result.user;
    },
    [persist],
  );

  const switchRole = useCallback(
    async (role) => {
      const result = await api.post('/auth/demo-login', { role });
      persist(result.token, result.user);
      return result.user;
    },
    [persist],
  );

  const value = useMemo(
    () => ({
      token,
      user,
      booting,
      login,
      demoLogin,
      switchRole,
      logout,
      isRole: (...roles) => Boolean(user && roles.includes(user.role)),
    }),
    [token, user, booting, login, demoLogin, switchRole, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
