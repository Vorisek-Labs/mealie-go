import React, { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { WebView, WebViewMessageEvent, WebViewNavigation } from 'react-native-webview';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OIDC_LOGIN_PATH } from '../lib/mealieApi';
import type { ProxyHeader } from '../lib/mealieApi';
import { radius, spacing, typography, makeStyles, useTheme } from '../theme';

interface Props {
  serverUrl: string;
  proxyHeaders: ProxyHeader[];
  providerName: string;
  onSuccess: (token: string) => void;
  onCancel: () => void;
}

// Detection strategy (v1.4.0, replacing the earlier document.cookie read
// that failed in the field): instead of trying to READ the auth cookie --
// which breaks whenever it's httpOnly, renamed, partitioned, or stored
// differently across Mealie versions (the backend stopped setting its own
// cookie in Nov 2025's #6601, so cookie mechanics genuinely differ between
// versions users run) -- ask the server. Mealie's get_current_user accepts
// the auth cookie in lieu of an Authorization header on every version
// checked (v2-era and current), so an in-page fetch of /api/auth/refresh
// with credentials attached succeeds exactly when the WebView holds a
// valid session, whatever form that session's cookie takes, and the JSON
// response hands us a fresh access_token that injected JS can always read.
//
// Both scripts are origin-guarded: they no-op on the identity provider's
// own pages mid-redirect, and only probe once the WebView is back on the
// Mealie origin. The 'manual' variant additionally reports back WHY it
// didn't find a session (wrong origin, HTTP status, network error, or an
// unexpected response shape) -- if this rework also fails in the field,
// the point is to get a real diagnosis from that report instead of another
// round of guessing blind.
// Mealie v3.25.0 (#8200) turned /api/auth/refresh from GET into POST; the
// GET is gone (405) on current servers and the POST is a 405 on older
// ones (or whatever a proxy says), so try POST and fall back to GET on any
// non-401 failure. A GET on v3.25+ is a 200 HTML page, which the JSON parse
// below rejects. Before v1.9.1 this only sent GET, which
// is why SSO sign-in here never completed on v3.25+ servers.
const REFRESH_FETCH_JS = `
  var refreshFetch = function(base) {
    var opts = { credentials: 'include', headers: { 'Accept': 'application/json' } };
    return fetch(base + '/api/auth/refresh', Object.assign({ method: 'POST' }, opts)).then(function(r) {
      return (r.ok || r.status === 401) ? r : fetch(base + '/api/auth/refresh', Object.assign({ method: 'GET' }, opts));
    });
  };
`;

function buildProbe(serverUrl: string, expectedOrigin: string, kind: 'poll' | 'manual'): string {
  return `
(function() {
  var reportNotFound = function(reason) {
    if ('${kind}' === 'manual') {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'not-found', reason: reason }));
    }
  };
  if (window.location.origin !== ${JSON.stringify(expectedOrigin)}) {
    reportNotFound('wrong-origin: currently on ' + window.location.href.slice(0, 200));
    return;
  }
  ${REFRESH_FETCH_JS}
  refreshFetch(${JSON.stringify(serverUrl)})
    .then(function(r) {
      if (!r.ok) { reportNotFound('http-' + r.status + ' ' + r.statusText); return { __handled: true }; }
      return r.json();
    })
    .then(function(data) {
      if (data && data.__handled) return;
      if (data && data.access_token) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'token', token: data.access_token, via: '${kind}' }));
      } else {
        reportNotFound('unexpected-response: ' + JSON.stringify(data).slice(0, 150));
      }
    })
    .catch(function(e) {
      reportNotFound('fetch-error: ' + (e && e.message ? e.message : String(e)));
    });
})();
true;
`;
}

function buildPollScript(serverUrl: string, expectedOrigin: string): string {
  return `
(function() {
  if (window.__mealieOidcProbe) return;
  if (window.location.origin !== ${JSON.stringify(expectedOrigin)}) return;
  window.__mealieOidcProbe = true;
  ${REFRESH_FETCH_JS}
  var attempts = 0;
  var interval = setInterval(function() {
    attempts++;
    if (attempts > 90) { clearInterval(interval); return; }
    refreshFetch(${JSON.stringify(serverUrl)})
      .then(function(r) { return r.ok ? r.json() : null; })
      .then(function(data) {
        if (data && data.access_token) {
          clearInterval(interval);
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'token', token: data.access_token, via: 'poll' }));
        }
      })
      .catch(function() {});
  }, 2000);
})();
true;
`;
}

export default function OidcLoginModal({ serverUrl, proxyHeaders, providerName, onSuccess, onCancel }: Props) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const doneRef = useRef(false);
  const webViewRef = useRef<WebView>(null);

  // serverUrl may include a subpath (Mealie's SUB_PATH installs), so the
  // fetch above uses the full serverUrl as its base while the origin guard
  // compares only scheme+host+port, which is all location.origin carries.
  const expectedOrigin = useMemo(() => {
    try {
      return new URL(serverUrl).origin;
    } catch {
      return serverUrl;
    }
  }, [serverUrl]);

  const headersRecord: Record<string, string> = {};
  proxyHeaders.forEach(h => { if (h.name.trim()) headersRecord[h.name.trim()] = h.value; });

  const handleMessage = (event: WebViewMessageEvent) => {
    if (doneRef.current) return;
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data?.type === 'token' && data.token) {
        doneRef.current = true;
        onSuccess(data.token);
      } else if (data?.type === 'not-found') {
        // `reason` is diagnostic text (origin/HTTP status/error message),
        // deliberately not translated -- if this gets relayed back in a bug
        // report, it needs to stay legible to whoever reads it here, not
        // roundtrip through translation first.
        const reason = typeof data.reason === 'string' ? data.reason : 'unknown';
        Alert.alert(
          t('oidc.notSignedInTitle'),
          `${t('oidc.notSignedInMsg')}\n\n${t('oidc.diagnosticLabel')}: ${reason}`
        );
      }
    } catch {
      // Ignore malformed messages -- nothing else posts to this bridge.
    }
  };

  // Mealie's login page redirects to itself with ?direct=1 when its own
  // OIDC exchange fails (see login.vue's oidcAuthenticate catch block) --
  // treat that as a clear failure signal instead of leaving the WebView
  // open forever with no token ever arriving.
  const handleNavStateChange = (nav: WebViewNavigation) => {
    setLoading(nav.loading);
    if (!doneRef.current && /[?&]direct=1(&|$)/.test(nav.url)) {
      doneRef.current = true;
      onCancel();
    }
  };

  // Redundant with the poll script's own interval -- cheap insurance in
  // case that interval never got installed on a given page load for any
  // reason (e.g. a full-page reload racing the injection). Runs per load.
  const handleLoadEnd = () => {
    if (!doneRef.current) webViewRef.current?.injectJavaScript(buildProbe(serverUrl, expectedOrigin, 'poll'));
  };

  const handleManualCheck = () => {
    webViewRef.current?.injectJavaScript(buildProbe(serverUrl, expectedOrigin, 'manual'));
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onCancel}>
      <View style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onCancel} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text style={styles.cancel}>{t('oidc.cancel')}</Text>
          </TouchableOpacity>
          <Text style={styles.title} numberOfLines={1}>{t('oidc.title', { provider: providerName })}</Text>
          <View style={{ width: 60 }} />
        </View>
        <View style={styles.webviewWrapper}>
          <WebView
            ref={webViewRef}
            style={styles.webview}
            source={{ uri: `${serverUrl}${OIDC_LOGIN_PATH}`, headers: headersRecord }}
            onMessage={handleMessage}
            onNavigationStateChange={handleNavStateChange}
            onLoadEnd={handleLoadEnd}
            injectedJavaScript={buildPollScript(serverUrl, expectedOrigin)}
            sharedCookiesEnabled
            // Starts every in-app sign-in from an empty cookie store (on
            // Android this clears the app's CookieManager when the WebView
            // is created). Without it, a Mealie session cookie from an
            // earlier sign-in survives the app's own sign-out, and the next
            // tap on SSO silently signs back in as that previous user --
            // found testing v1.9.1. The app itself authenticates with bearer
            // tokens, never cookies, so nothing else loses anything.
            incognito
            startInLoadingState
          />
          {loading && (
            <View style={styles.loadingOverlay} pointerEvents="none">
              <ActivityIndicator color={colors.primary} size="large" />
            </View>
          )}
        </View>
        {/* Manual fallback -- if the automatic detection above misses for
            any reason, this forces an immediate server-side session check
            instead of leaving the user stuck after they've signed in. */}
        <TouchableOpacity style={[styles.manualCheckButton, { marginBottom: spacing.md + insets.bottom }]} onPress={handleManualCheck}>
          <Text style={styles.manualCheckText}>{t('oidc.manualContinue')}</Text>
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.md, paddingTop: spacing.xl, paddingBottom: spacing.md,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  cancel: { fontSize: typography.size.md, color: colors.textSecondary, width: 60 },
  title: { flex: 1, textAlign: 'center', fontSize: typography.size.lg, fontWeight: typography.weight.bold, color: colors.textPrimary },
  webviewWrapper: { flex: 1 },
  webview: { flex: 1 },
  loadingOverlay: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background,
  },
  manualCheckButton: {
    margin: spacing.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.primary,
    borderRadius: radius.md, paddingVertical: spacing.md, alignItems: 'center',
  },
  manualCheckText: {
    color: colors.primary, fontWeight: typography.weight.semibold, fontSize: typography.size.md,
  },
}));
