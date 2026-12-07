'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';

const ZenythSessionContext = createContext({
  user: null,
  website: null,
  loading: true,
  refreshSession: async () => {}
});

export function ZenythSessionProvider({ children }) {
  const [user, setUser] = useState(null);
  const [website, setWebsite] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    try {
      const res = await fetch('/api/me', { cache: 'no-store' });
      if (res.status === 401 || !res.ok) {
        setUser(null);
        setLoading(false);
        return null;
      }
      const data = await res.json();
      setUser(data.user || null);
      setWebsite(data.website || null);
      setLoading(false);
      return data.user || null;
    } catch {
      setLoading(false);
      return null;
    }
  }, []);

  useEffect(() => {
    refreshSession();
    const timer = setInterval(refreshSession, 30_000);
    return () => clearInterval(timer);
  }, [refreshSession]);

  return (
    <ZenythSessionContext.Provider value={{ user, website, loading, refreshSession }}>
      {children}
    </ZenythSessionContext.Provider>
  );
}

export function useZenythSession() {
  return useContext(ZenythSessionContext);
}
