import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import {
  OIDC_NATIVE_REDIRECT_URI, exchangeNativeOidcCode,
} from './mealieApi';
import type { NativeOidcConfig, ProxyHeader } from './mealieApi';

// System-browser OIDC sign-in against Mealie's native endpoints (v3.23.0+).
// See OIDC_NATIVE_REDIRECT_URI in mealieApi.ts for why this replaced the
// WebView as the primary path. Standard OAuth 2.0 authorization-code + PKCE
// (RFC 7636) with a state check and an OIDC nonce; Mealie verifies the ID
// token's nonce during the exchange.

export type NativeOidcResult =
  | { type: 'token'; token: string }
  // The browser was closed without a redirect back to the app. Also what an
  // unregistered redirect URI looks like from here: the provider shows its
  // own error page and never redirects.
  | { type: 'cancelled' }
  // The provider redirected back with an error (access_denied, etc.).
  | { type: 'error'; message: string };

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach(b => { binary += String.fromCharCode(b); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomString(byteCount = 32): string {
  return base64Url(Crypto.getRandomBytes(byteCount));
}

function parseQuery(url: string): Record<string, string> {
  const params: Record<string, string> = {};
  const query = url.split('#')[0].split('?')[1] ?? '';
  for (const pair of query.split('&')) {
    if (!pair) continue;
    const [k, v = ''] = pair.split('=');
    params[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' '));
  }
  return params;
}

export async function signInWithNativeOidc(
  serverUrl: string,
  proxyHeaders: ProxyHeader[],
  config: NativeOidcConfig,
): Promise<NativeOidcResult> {
  const verifier = randomString(32);
  const challenge = (await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 },
  )).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const state = randomString(16);
  const nonce = randomString(16);

  const query = new URLSearchParams({
    response_type: 'code',
    client_id: config.client_id,
    redirect_uri: OIDC_NATIVE_REDIRECT_URI,
    scope: config.scope,
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();
  const sep = config.authorization_endpoint.includes('?') ? '&' : '?';
  const authUrl = `${config.authorization_endpoint}${sep}${query}`;

  // Only an https authorization endpoint is opened: the URL comes from the
  // server, and handing the OS an arbitrary scheme isn't something a
  // sign-in button should be able to do.
  if (!/^https?:\/\//i.test(config.authorization_endpoint)) {
    return { type: 'error', message: `Unexpected authorization endpoint: ${config.authorization_endpoint.slice(0, 100)}` };
  }

  let result: WebBrowser.WebBrowserAuthSessionResult;
  try {
    result = await WebBrowser.openAuthSessionAsync(authUrl, OIDC_NATIVE_REDIRECT_URI, {
      showInRecents: true,
    });
  } catch (e) {
    // No browser that can host the session (some de-Googled phones). The
    // caller offers the in-app WebView instead.
    return { type: 'error', message: `browser: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (result.type !== 'success' || !result.url) return { type: 'cancelled' };

  const params = parseQuery(result.url);
  if (params.state !== state) return { type: 'error', message: 'state-mismatch' };
  if (params.error) {
    return { type: 'error', message: params.error_description ? `${params.error}: ${params.error_description}` : params.error };
  }
  if (!params.code) return { type: 'error', message: 'no-code-in-redirect' };

  const token = await exchangeNativeOidcCode(serverUrl, proxyHeaders, {
    code: params.code,
    code_verifier: verifier,
    redirect_uri: OIDC_NATIVE_REDIRECT_URI,
    nonce,
  });
  return { type: 'token', token };
}
