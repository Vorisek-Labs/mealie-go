import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import {
  api, getServerUrl, getToken, saveServerUrl, saveToken, clearCredentials, setUnauthorizedListener,
  setTokenRenewedListener,
  saveProfile, getSavedProfile,
} from '../lib/mealieApi';
import { awayTooLong, markActive } from '../lib/autoSignOut';
import i18n from '../i18n';
import { clearRecipeFilterOptionsCache } from '../hooks/useRecipeFilterOptions';
import type { UserProfile } from '../types';

// Refresh well before expiry so the user is never forced to a surprise
// re-login mid-session. /api/auth/refresh only works on a token that's
// still valid, so this must run proactively, not on 401.
//
// The schedule comes from the token itself: past the halfway point of its
// lifetime (iat..exp), refresh. A fixed 6h timer used to do this, which
// loses the session outright on a server whose TOKEN_TIME is under 6h
// (Mealie allows down to 1h, and since v3.25 recommends lowering it).
// Tokens without iat are refreshed at every launch, then every 6h.
const CHECK_INTERVAL_MS = 15 * 60 * 1000;
const FALLBACK_REFRESH_MS = 6 * 60 * 60 * 1000;

interface TokenClaims { exp?: number; iat?: number; long_token?: boolean }

function decodeClaims(token: string): TokenClaims | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)));
  } catch {
    return null;
  }
}

function refreshDue(token: string, lastRefreshAt: number): boolean {
  const claims = decodeClaims(token);
  // Long-lived API tokens (pasted on the Connect screen) can't be refreshed:
  // Mealie v3.25+ refuses with a 400 so a revoked API token can't be
  // laundered into a session token. They last years anyway.
  if (claims?.long_token) return false;
  const now = Date.now() / 1000;
  if (claims?.exp && claims?.iat && claims.exp > claims.iat) {
    return now >= claims.iat + (claims.exp - claims.iat) / 2;
  }
  // Mealie before v3.25 signs tokens with exp only (no iat; checked at
  // v2.0.0 and v3.0.0), so the lifetime is unknown: refresh at launch and
  // every 6h after that, and also when under an hour is left, which covers a short
  // TOKEN_TIME that the 6h timer alone would miss.
  if (claims?.exp && claims.exp - now < 3600) return true;
  return Date.now() - lastRefreshAt >= FALLBACK_REFRESH_MS;
}

interface AuthContextType {
  user: UserProfile | null;
  serverUrl: string;
  token: string;
  loading: boolean;
  // True only immediately after an explicit signIn() this app session — never
  // true for a session auto-restored from a saved token on cold start. Used
  // to gate the Welcome screen so it only ever appears right after a real
  // login action, not every time an already-logged-in user reopens the app.
  justSignedIn: boolean;
  signIn: (serverUrl: string, token: string, user: UserProfile) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  serverUrl: '',
  token: '',
  loading: true,
  justSignedIn: false,
  signIn: async () => {},
  logout: async () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [serverUrl, setServerUrl] = useState('');
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [justSignedIn, setJustSignedIn] = useState(false);
  const signedInRef = useRef(false);

  const checkSession = useCallback(async () => {
    try {
      const [url, tok] = await Promise.all([getServerUrl(), getToken()]);
      if (!url || !tok) return;
      if (await awayTooLong()) {
        await clearCredentials();
        Alert.alert(i18n.t('session.expiredTitle'), i18n.t('session.awayMsg'));
        return;
      }
      markActive().catch(() => {});
      setServerUrl(url);
      setToken(tok);
      const profile = await api.getSelf();
      setUser(profile);
      signedInRef.current = true;
    } catch (e) {
      // Only a rejected token ends the session. Before this, ANY failure --
      // phone offline, away from a LAN-only server, a proxy hiccup -- wiped
      // the saved token at launch and forced a full re-login.
      if (e instanceof Error && e.message === 'UNAUTHORIZED') {
        await clearCredentials();
      } else {
        // Offline or server down: stay signed in. Each screen reports its own error.
        const saved = await getSavedProfile();
        if (saved) {
          setUser(saved);
          signedInRef.current = true;
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { checkSession(); }, [checkSession]);

  useEffect(() => { if (user) saveProfile(user).catch(() => {}); }, [user]);

  // 0 so a launch counts as due: with a clock that started at launch, someone who
  // only opens the app briefly would never reach the 6h mark.
  const lastRefreshRef = useRef(0);
  const silentRefresh = useCallback(async () => {
    if (!signedInRef.current) return;
    try {
      if (!refreshDue(await getToken(), lastRefreshRef.current)) return;
      const { access_token } = await api.refreshToken();
      if (!signedInRef.current) return;
      await saveToken(access_token);
      lastRefreshRef.current = Date.now();
      setToken(access_token);
    } catch {
      // Non-fatal — the existing token may still be valid, or the user will
      // be prompted to re-login next time a request actually fails with 401.
    }
  }, []);

  // A session restored at launch may already be past its halfway point.
  useEffect(() => { if (user) silentRefresh(); }, [user, silentRefresh]);

  const signIn = useCallback(async (url: string, tok: string, profile: UserProfile) => {
    await Promise.all([saveServerUrl(url), saveToken(tok)]);
    setServerUrl(url.replace(/\/$/, ''));
    setToken(tok);
    setUser(profile);
    signedInRef.current = true;
    lastRefreshRef.current = Date.now();
    markActive().catch(() => {});
    setJustSignedIn(true);
  }, []);

  const logout = useCallback(async () => {
    await clearCredentials();
    // Tags/categories/tools/foods are cached per session and describe ONE
    // server — without this the next account would see the old server's lists.
    clearRecipeFilterOptionsCache();
    signedInRef.current = false;
    setJustSignedIn(false);
    setUser(null);
    setServerUrl('');
    setToken('');
  }, []);

  useEffect(() => {
    // The time away is checked before it is reset. That holds for the timer too:
    // one left over from before the phone slept can fire ahead of 'active'.
    const onActive = async () => {
      if (signedInRef.current && await awayTooLong()) {
        if (!signedInRef.current) return;
        signedInRef.current = false;
        await logout();
        Alert.alert(i18n.t('session.expiredTitle'), i18n.t('session.awayMsg'));
        return;
      }
      if (!signedInRef.current) return;
      markActive().catch(() => {});
      silentRefresh();
    };
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') onActive();
    }, CHECK_INTERVAL_MS);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') onActive();
      else if (state === 'background' && signedInRef.current) markActive().catch(() => {});
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [silentRefresh, logout]);

  useEffect(() => {
    setTokenRenewedListener(tok => {
      lastRefreshRef.current = Date.now();
      setToken(tok);
    });
    return () => setTokenRenewedListener(null);
  }, []);

  // Confirmed with /users/self first, so a single route answering 401 can't sign
  // anyone out. The ref also stops that check from re-triggering itself.
  const checkingRef = useRef(false);
  useEffect(() => {
    setUnauthorizedListener(async () => {
      if (!signedInRef.current || checkingRef.current) return;
      checkingRef.current = true;
      try {
        await api.getSelf();
      } catch (e) {
        if (signedInRef.current && e instanceof Error && e.message === 'UNAUTHORIZED') {
          await logout();
          Alert.alert(i18n.t('session.expiredTitle'), i18n.t('session.expiredMsg'));
        }
      } finally {
        checkingRef.current = false;
      }
    });
    return () => setUnauthorizedListener(null);
  }, [logout]);

  return (
    <AuthContext.Provider value={{ user, serverUrl, token, loading, justSignedIn, signIn, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
