import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import type {
  UserProfile, PaginatedResponse, RecipeSummary, Recipe,
  MealPlanEntry, CreateMealPlanEntry,
  ShoppingList, ShoppingListWithItems, ShoppingListItem,
  Cookbook, CookbookInput, RecipeTag, RecipeCategory, RecipeTool, RecipeUnit, RecipeFood,
  CreateFoodInput, CreateUnitInput, ParsedIngredient, RecipeComment, ShoppingLabel,
  UserRatingSummary, RecipeShareToken, RecipeSuggestion,
} from '../types';
import i18n from '../i18n';
import { normalizeItemChanges, type ShoppingItemChanges } from './shoppingItems';

const SERVER_URL_KEY = 'mealie_go.server_url';
const TOKEN_KEY = 'mealie_go.auth_token';
const SAVED_ACCOUNTS_KEY = 'mealie_go.saved_accounts';
const PROXY_HEADERS_KEY = 'mealie_go.proxy_headers';
const PROFILE_KEY = 'mealie_go.profile';
const SAVED_PROXY_HEADERS_KEY = 'mealie_go.saved_proxy_headers';

export interface SavedAccount {
  serverUrl: string;
  username: string;
  password: string;
}

// Custom headers some self-hosted setups require just to reach Mealie at all —
// e.g. a reverse proxy in front of the server gating access with an API key
// header, or Cloudflare Access's CF-Access-Client-Id/Secret pair. Header
// *values* can be secrets (an Access service token, a shared API key), so
// both the active-session copy and the per-server "remembered" copy live in
// expo-secure-store, same reasoning as SavedAccount passwords above.
export interface ProxyHeader {
  name: string;
  value: string;
}

function headersToRecord(headers: ProxyHeader[]): Record<string, string> {
  const record: Record<string, string> = {};
  for (const h of headers) {
    // Trim the value too, not just the name -- a pasted API key/token with
    // invisible leading/trailing whitespace (very easy to pick up copying
    // from a web page, terminal, or password manager) would otherwise be
    // sent byte-for-byte wrong, and most reverse proxies do an exact-match
    // check on header values, so a single stray space silently breaks it.
    if (h.name.trim()) record[h.name.trim()] = h.value.trim();
  }
  return record;
}

// Swaps http:// <-> https://, or returns null if the URL doesn't start with
// either (shouldn't happen — ConnectScreen requires one of the two).
function flipUrlScheme(url: string): string | null {
  if (url.startsWith('https://')) return `http://${url.slice('https://'.length)}`;
  if (url.startsWith('http://')) return `https://${url.slice('http://'.length)}`;
  return null;
}

// Active for the current signed-in session — read fresh on every request,
// independent of the "remember" toggle below (mirrors how the auth token
// itself always persists across app restarts regardless of that toggle).
export async function getProxyHeaders(): Promise<ProxyHeader[]> {
  const raw = await SecureStore.getItemAsync(PROXY_HEADERS_KEY);
  return raw ? (JSON.parse(raw) as ProxyHeader[]) : [];
}

export async function saveProxyHeaders(headers: ProxyHeader[]): Promise<void> {
  if (headers.length === 0) {
    await SecureStore.deleteItemAsync(PROXY_HEADERS_KEY);
    return;
  }
  await SecureStore.setItemAsync(PROXY_HEADERS_KEY, JSON.stringify(headers));
}

async function getSavedProxyHeadersMap(): Promise<Record<string, ProxyHeader[]>> {
  const raw = await SecureStore.getItemAsync(SAVED_PROXY_HEADERS_KEY);
  return raw ? (JSON.parse(raw) as Record<string, ProxyHeader[]>) : {};
}

// Per-server remembered headers, offered back next time that server URL is
// picked from the Connect screen's dropdown — same "remember or not" choice
// as saved account passwords, just keyed by server instead of by account.
export async function getSavedProxyHeadersForServer(serverUrl: string): Promise<ProxyHeader[]> {
  const map = await getSavedProxyHeadersMap();
  return map[serverUrl] ?? [];
}

export async function saveProxyHeadersForServer(serverUrl: string, headers: ProxyHeader[]): Promise<void> {
  const map = await getSavedProxyHeadersMap();
  if (headers.length === 0) {
    delete map[serverUrl];
  } else {
    map[serverUrl] = headers;
  }
  await SecureStore.setItemAsync(SAVED_PROXY_HEADERS_KEY, JSON.stringify(map));
}

export async function removeSavedProxyHeadersForServer(serverUrl: string): Promise<void> {
  const map = await getSavedProxyHeadersMap();
  if (!(serverUrl in map)) return;
  delete map[serverUrl];
  await SecureStore.setItemAsync(SAVED_PROXY_HEADERS_KEY, JSON.stringify(map));
}

// Saved accounts include plaintext passwords (so the login form can
// autofill them), so this list lives in expo-secure-store (Android
// Keystore-encrypted, and excluded from Android's app-data backups) —
// NOT AsyncStorage, which is neither encrypted nor backup-excluded.
export async function getSavedAccounts(): Promise<SavedAccount[]> {
  const raw = await SecureStore.getItemAsync(SAVED_ACCOUNTS_KEY);
  if (raw) return JSON.parse(raw) as SavedAccount[];

  // One-time migration for installs that saved this list before the fix
  // above: move it out of plaintext AsyncStorage and wipe the old copy.
  const legacy = await AsyncStorage.getItem(SAVED_ACCOUNTS_KEY);
  if (!legacy) return [];
  await SecureStore.setItemAsync(SAVED_ACCOUNTS_KEY, legacy);
  await AsyncStorage.removeItem(SAVED_ACCOUNTS_KEY);
  return JSON.parse(legacy) as SavedAccount[];
}

export async function saveAccount(account: SavedAccount): Promise<void> {
  const accounts = await getSavedAccounts();
  const filtered = accounts.filter(
    a => !(a.serverUrl === account.serverUrl && a.username === account.username)
  );
  filtered.unshift(account);
  await SecureStore.setItemAsync(SAVED_ACCOUNTS_KEY, JSON.stringify(filtered));
}

// Used when someone signs in with "Remember this account" turned off — if a
// password for that exact server + username was saved from an earlier login,
// leaving it in place would make the toggle a lie.
export async function removeAccount(serverUrl: string, username: string): Promise<void> {
  const accounts = await getSavedAccounts();
  const filtered = accounts.filter(a => !(a.serverUrl === serverUrl && a.username === username));
  if (filtered.length === accounts.length) return;
  await SecureStore.setItemAsync(SAVED_ACCOUNTS_KEY, JSON.stringify(filtered));
}

// Servers signed into via SSO, offered in the Connect screen's server
// dropdown alongside saved password accounts (which can't list them: there's
// no username or password to save). Only URLs, nothing secret, so plain
// AsyncStorage is fine.
const SSO_SERVERS_KEY = 'mealie_go.sso_servers';

export async function getSsoServers(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(SSO_SERVERS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((u): u is string => typeof u === 'string') : [];
  } catch {
    return [];
  }
}

export async function addSsoServer(url: string): Promise<void> {
  const clean = url.replace(/\/$/, '');
  const list = (await getSsoServers()).filter(u => u !== clean);
  list.unshift(clean);
  await AsyncStorage.setItem(SSO_SERVERS_KEY, JSON.stringify(list.slice(0, 20)));
}

// "Forget this server" from the Connect screen's dropdown: every saved
// account (and its password) for it, its SSO entry, and its remembered proxy
// headers. Doesn't touch an active session -- the dropdown is only shown
// while signed out.
export async function removeSavedServer(serverUrl: string): Promise<void> {
  const clean = serverUrl.replace(/\/$/, '');
  const accounts = await getSavedAccounts();
  const keep = accounts.filter(a => a.serverUrl !== clean);
  if (keep.length !== accounts.length) await SecureStore.setItemAsync(SAVED_ACCOUNTS_KEY, JSON.stringify(keep));
  const sso = await getSsoServers();
  if (sso.includes(clean)) await AsyncStorage.setItem(SSO_SERVERS_KEY, JSON.stringify(sso.filter(u => u !== clean)));
  await removeSavedProxyHeadersForServer(clean);
}

export async function getServerUrl(): Promise<string> {
  return (await AsyncStorage.getItem(SERVER_URL_KEY)) ?? '';
}

export async function saveServerUrl(url: string): Promise<void> {
  await AsyncStorage.setItem(SERVER_URL_KEY, url.replace(/\/$/, ''));
}

export async function getToken(): Promise<string> {
  return (await SecureStore.getItemAsync(TOKEN_KEY)) ?? '';
}

export async function saveToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

// The signed-in user as last seen, so a launch while the server is unreachable
// still opens the app instead of the sign-in form.
export async function saveProfile(profile: UserProfile): Promise<void> {
  await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
}

export async function getSavedProfile(): Promise<UserProfile | null> {
  try {
    return JSON.parse((await AsyncStorage.getItem(PROFILE_KEY)) ?? 'null');
  } catch {
    return null;
  }
}

export async function clearCredentials(): Promise<void> {
  await AsyncStorage.removeItem(PROFILE_KEY);
  await AsyncStorage.removeItem(SERVER_URL_KEY);
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  // Session-only — the per-server "remembered" copy (if any) intentionally
  // survives logout, same as saved accounts do.
  await SecureStore.deleteItemAsync(PROXY_HEADERS_KEY);
}

// Mealie's own API never legitimately returns 405 during normal use — every
// route either exists and accepts the method the app sends, or doesn't
// exist at all (confirmed against Mealie's own router/scraper source; even
// a fully-blocked URL-import scrape surfaces as a 400, never a passthrough
// status). So a 405 on a request we built correctly is always a routing
// mismatch, most often a request that got silently redirected and
// downgraded from POST/PUT/DELETE to GET along the way — the default
// behavior of most HTTP clients (including Android's OkHttp under RN's
// fetch) when following a 301/302, which commonly happens when a server
// force-redirects http -> https (via Nginx Proxy Manager, Caddy, Traefik,
// etc.) and the saved server URL still uses the other scheme. A genuine 405
// means the server never actually processed the request, so retrying is
// always safe — this one retry goes straight to the opposite scheme,
// reaching the server directly without needing a redirect at all.
async function retryOnRedirectDowngrade(
  res: Response, serverUrl: string, refetch: (base: string) => Promise<Response>
): Promise<Response> {
  if (res.status !== 405) return res;
  const flipped = flipUrlScheme(serverUrl);
  if (!flipped) return res;
  const retryRes = await refetch(flipped);
  if (retryRes.status === 405) return res;
  await saveServerUrl(flipped);
  return retryRes;
}

// Told whenever Mealie refuses the saved token, so a session that expires or is
// revoked while the app is open ends on the sign-in screen instead of leaving
// every screen failing until the app is restarted.
let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedListener(listener: (() => void) | null) {
  onUnauthorized = listener;
}

function unauthorized(): Error {
  onUnauthorized?.();
  return new Error('UNAUTHORIZED');
}

// Told when an expired sign-in was replaced using the saved password, so images
// (which send the token themselves) get the new one too.
let onTokenRenewed: ((token: string) => void) | null = null;

export function setTokenRenewedListener(listener: ((token: string) => void) | null) {
  onTokenRenewed = listener;
}

let renewal: Promise<boolean> | null = null;
// The token whose saved password the server refused. Mealie locks an account
// after a few wrong passwords, so each expired token gets one attempt only.
let refusedToken = '';

/**
 * Called when the server refuses `staleToken`. Signs in again with the saved
 * password, if there is one for the signed-in user. True means a working token is
 * now saved and the request can be repeated. Throws if the server couldn't be
 * reached, which says nothing about whether the password is still right.
 */
function renewSession(staleToken: string): Promise<boolean> {
  renewal ??= signInWithSavedPassword(staleToken).finally(() => { renewal = null; });
  return renewal;
}

async function signInWithSavedPassword(staleToken: string): Promise<boolean> {
  const [serverUrl, current, profile, accounts] = await Promise.all([
    getServerUrl(), getToken(), getSavedProfile(), getSavedAccounts(),
  ]);
  if (!serverUrl || !current) return false; // signed out meanwhile
  if (current !== staleToken) return true; // another request already renewed it
  if (!profile || staleToken === refusedToken) return false;
  // Only ever the same person: a server can have several saved accounts.
  const names = [profile.username, profile.email].filter(Boolean).map(n => n!.toLowerCase());
  const account = accounts.find(a => a.serverUrl === serverUrl && names.includes(a.username.toLowerCase()));
  if (!account) return false;

  let result: { token: string; serverUrl: string };
  try {
    result = await login(serverUrl, account.username, account.password, await getProxyHeaders());
  } catch (e) {
    if (!(e instanceof LoginRefusedError)) throw e;
    refusedToken = staleToken;
    return false;
  }
  if ((await getToken()) !== staleToken) return false; // signed out while this ran
  await saveToken(result.token);
  if (result.serverUrl !== serverUrl) await saveServerUrl(result.serverUrl);
  onTokenRenewed?.(result.token);
  return true;
}

// A server that accepts the connection and then never answers would otherwise
// leave a screen spinning forever. Writes and whole-library reads get longer.
const READ_TIMEOUT_MS = 30_000;
const SLOW_TIMEOUT_MS = 90_000;

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = READ_TIMEOUT_MS): Promise<Response> {
  if (!timeoutMs) return fetch(url, init);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (e) {
    if (controller.signal.aborted) throw new Error(i18n.t('common.timeout'));
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// A proxy that can't reach Mealie answers with a whole web page (show its title, not its source)
// or a bare "error code: 502", which only repeats the status shown in front of it.
function errorBody(text: string): string {
  if (/^\s*error code:\s*\d+\s*$/i.test(text)) return "the server can't be reached";
  if (!/^\s*<(?:!doctype|html|!--)/i.test(text)) return text.slice(0, 300);
  return /<title>([^<]*)<\/title>/i.exec(text)?.[1].trim() || 'the server returned an error page';
}

// timeoutMs 0 means no limit, for calls where the server does long work.
async function request<T>(
  path: string, options: RequestInit & { timeoutMs?: number } = {}, renewed = false
): Promise<T> {
  const [serverUrl, token, proxyHeaders] = await Promise.all([getServerUrl(), getToken(), getProxyHeaders()]);
  const headers = {
    ...headersToRecord(proxyHeaders),
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
    ...(options.headers as Record<string, string>),
  };
  const slow = (options.method ?? 'GET') !== 'GET' || path.includes('perPage=-1');
  const timeoutMs = options.timeoutMs ?? (slow ? SLOW_TIMEOUT_MS : READ_TIMEOUT_MS);
  const doFetch = (base: string) => fetchWithTimeout(`${base}${path}`, { ...options, headers }, timeoutMs);

  const res = await retryOnRedirectDowngrade(await doFetch(serverUrl), serverUrl, doFetch);
  if (res.status === 401) {
    if (!renewed && await renewSession(token)) return request<T>(path, options, true);
    throw unauthorized();
  }
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`${res.status}: ${errorBody(text)}`);
  }
  if (res.status === 204) return undefined as unknown as T;
  return res.json() as Promise<T>;
}

// Multipart uploads must NOT set a Content-Type header — fetch derives the
// multipart/form-data boundary itself from the FormData body.
// Thrown when an import's connection broke before Mealie reported a result: a
// network drop, a proxy gateway error (Cloudflare's 524 and friends), or a
// stream that closed early. Mealie runs the import as a detached task that
// nothing cancels, so the recipe usually still gets saved -- callers should
// look for it (api.waitForImportedRecipe) rather than report a failure the
// user would "fix" by importing a duplicate.
export class ImportConnectionError extends Error {}

// Mealie older than v3.23.0 has no /create/ai route. Raised when a link or
// text was given, which the old photos-only /create/image route can't take.
export class AiImportUnsupportedError extends Error {}

const GATEWAY_STATUSES = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527, 530]);

// For the non-streaming fallback routes, which fail through request()'s
// plain "<status>: <body>" errors instead.
function asImportError(e: unknown): unknown {
  if (!(e instanceof Error)) return e;
  const status = Number(/^(\d{3}):/.exec(e.message)?.[1]);
  if (GATEWAY_STATUSES.has(status) || e.message === 'Network request failed') {
    return new ImportConnectionError(e.message);
  }
  return e;
}

export interface GroupAiSettings {
  aiEnabled: boolean;
  imageProviderEnabled: boolean;
  audioProviderEnabled: boolean;
}

export interface AiImportInput {
  url?: string;
  content?: string;
  images: string[];
  translateLanguage?: string;
}

interface ImportOptions {
  language?: string;
  onProgress?: (message: string) => void;
}

function imageFormPart(uri: string, index: number): Blob {
  const extension = extensionFromUri(uri);
  return {
    uri,
    name: `image_${index}.${extension}`,
    type: mimeTypeForExtension(extension),
  } as unknown as Blob;
}

// Recipe import over Mealie's streaming routes (/create/url/stream since
// v3.13.0, /create/ai/stream since v3.23.0). The plain routes send nothing
// back until the whole import is finished, and a video URL
// (Instagram/TikTok/YouTube) makes the server download the audio, transcribe
// it and run an LLM over the transcript first -- easily longer than the 100s a
// reverse proxy like Cloudflare waits for a response, which then fails the
// request with a 524 even though Mealie is still working. The stream routes
// answer immediately and emit Server-Sent Events as they go (`progress`
// {message}, then `done` {slug} or `error` {message}); they're what Mealie's
// own web UI uses. FastAPI also sends a `: ping` comment every 15s while a
// step is quiet (both 0.135.1, pinned by Mealie v3.13.0, and current), so a
// long transcription never trips a proxy's idle timeout either.
//
// XMLHttpRequest rather than fetch: RN's fetch can't read a response body
// incrementally, but RN's XHR delivers partial responseText through
// onprogress. Resolves null when the server doesn't have the route (404/405),
// so callers can fall back to the plain one.
async function streamRecipeImport(
  path: string,
  body: string | FormData,
  options?: ImportOptions,
): Promise<string | null> {
  const [serverUrl, token, proxyHeaders] = await Promise.all([getServerUrl(), getToken(), getProxyHeaders()]);
  const headers: Record<string, string> = {
    ...headersToRecord(proxyHeaders),
    Accept: 'text/event-stream',
    Authorization: `Bearer ${token}`,
  };
  // FormData gets its multipart Content-Type (with boundary) from RN itself.
  if (typeof body === 'string') headers['Content-Type'] = 'application/json';
  // Mealie translates its progress messages from this.
  if (options?.language) headers['Accept-Language'] = options.language;
  const onProgress = options?.onProgress;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let consumed = 0;
    let settled = false;
    const settle = (fn: () => void) => { if (!settled) { settled = true; fn(); } };

    const handleEvent = (block: string) => {
      let event = 'message';
      const dataLines: string[] = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
      }
      if (dataLines.length === 0) return;
      let data: { message?: string; slug?: string } = {};
      try { data = JSON.parse(dataLines.join('\n')); } catch { return; }
      if (event === 'progress' && data.message) onProgress?.(data.message);
      else if (event === 'done' && data.slug) settle(() => resolve(data.slug!));
      else if (event === 'error') settle(() => reject(new Error(data.message || 'Recipe import failed')));
    };

    const drain = () => {
      if (xhr.status < 200 || xhr.status >= 300) return;
      const text = xhr.responseText.replace(/\r\n?/g, '\n');
      let end: number;
      while ((end = text.indexOf('\n\n', consumed)) !== -1) {
        handleEvent(text.slice(consumed, end));
        consumed = end + 2;
      }
    };

    xhr.onprogress = drain;
    xhr.onload = () => {
      if (xhr.status === 404 || xhr.status === 405) return settle(() => resolve(null));
      if (xhr.status === 401) return settle(() => reject(unauthorized()));
      if (GATEWAY_STATUSES.has(xhr.status)) {
        return settle(() => reject(new ImportConnectionError(`${xhr.status}: ${errorBody(xhr.responseText)}`)));
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        return settle(() => reject(new Error(`${xhr.status}: ${errorBody(xhr.responseText) || 'Request failed'}`)));
      }
      drain();
      // A trailing event without its closing blank line.
      if (consumed < xhr.responseText.length) handleEvent(xhr.responseText.slice(consumed));
      settle(() => reject(new ImportConnectionError('The server closed the import stream without a result.')));
    };
    xhr.onerror = () => settle(() => reject(new ImportConnectionError('Network request failed')));

    xhr.open('POST', `${serverUrl}${path}`);
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.send(body);
  });
}

async function requestMultipart<T>(path: string, method: string, form: FormData, renewed = false): Promise<T> {
  const [serverUrl, token, proxyHeaders] = await Promise.all([getServerUrl(), getToken(), getProxyHeaders()]);
  const headers = { ...headersToRecord(proxyHeaders), Authorization: `Bearer ${token}` };
  const doFetch = (base: string) => fetch(`${base}${path}`, { method, headers, body: form });

  const res = await retryOnRedirectDowngrade(await doFetch(serverUrl), serverUrl, doFetch);
  if (res.status === 401) {
    if (!renewed && await renewSession(token)) return requestMultipart<T>(path, method, form, true);
    throw unauthorized();
  }
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`${res.status}: ${errorBody(text)}`);
  }
  if (res.status === 204) return undefined as unknown as T;
  return res.json() as Promise<T>;
}

function extensionFromUri(uri: string): string {
  const match = /\.([a-zA-Z0-9]+)$/.exec(uri.split('?')[0]);
  return (match?.[1] ?? 'jpg').toLowerCase();
}

function mimeTypeForExtension(ext: string): string {
  const known: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
    webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif',
    pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown',
    csv: 'text/csv', json: 'application/json',
  };
  return known[ext] ?? 'application/octet-stream';
}

// Kept alongside assetIconForExtension so the two lists can't drift — an
// attachment shown with a picture icon is exactly the one that should open in
// the in-app image viewer rather than being handed to an external app.
const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif'];

export function isImageFileName(fileName: string): boolean {
  const match = /\.([a-zA-Z0-9]+)$/.exec(fileName.split('?')[0]);
  return !!match && IMAGE_EXTENSIONS.includes(match[1].toLowerCase());
}

export function assetIconForExtension(ext: string): string {
  if (ext === 'pdf') return 'mdi-file-pdf-box';
  if (IMAGE_EXTENSIONS.includes(ext)) return 'mdi-file-image';
  if (ext === 'json') return 'mdi-code-json';
  return 'mdi-file';
}

export interface RecipeQueryParams {
  page?: number; perPage?: number; search?: string;
  tags?: string[]; categories?: string[]; tools?: string[]; foods?: string[];
  // Recipes within a single cookbook — combines with the filters above in the
  // same request (confirmed against Mealie's recipe list route).
  cookbook?: string;
  // Sorting. `orderBy` is a column name on Mealie's own RecipeModel, NOT the
  // camelCase name from the JSON response — confirmed against Mealie's schema
  // (`mealie/db/models/recipe/recipe.py` + the `SqlAlchemyBase` mixin) and
  // against the exact values its own web UI sends (`RecipeCardSection.vue`):
  // 'name', 'rating', 'created_at', 'updated_at', 'last_made'. Note
  // `updated_at` is a declared synonym for the real `update_at` column — both
  // resolve, but `updated_at` is what Mealie's own frontend sends, so match it.
  orderBy?: string;
  orderDirection?: 'asc' | 'desc';
  // Where NULLs land when sorting a nullable column (rating, last_made) —
  // 'first' | 'last', per Mealie's `OrderByNullPosition` enum.
  orderByNullPosition?: 'first' | 'last';
}

function buildRecipeQuery(params?: RecipeQueryParams): URLSearchParams {
  const q = new URLSearchParams({
    page: String(params?.page ?? 1),
    perPage: String(params?.perPage ?? 50),
    orderBy: params?.orderBy ?? 'name',
    orderDirection: params?.orderDirection ?? 'asc',
  });
  if (params?.orderByNullPosition) q.set('orderByNullPosition', params.orderByNullPosition);
  if (params?.search) q.set('search', params.search);
  if (params?.cookbook) q.set('cookbook', params.cookbook);
  if (params?.tags?.length) params.tags.forEach(t => q.append('tags', t));
  if (params?.categories?.length) params.categories.forEach(c => q.append('categories', c));
  if (params?.tools?.length) params.tools.forEach(t => q.append('tools', t));
  // foods must be UUIDs (foods have no slug)
  if (params?.foods?.length) params.foods.forEach(f => q.append('foods', f));
  return q;
}

/** The server answered and said no, as opposed to not being reachable. */
class LoginRefusedError extends Error {}

// Returns the resolved serverUrl alongside the token — see
// retryOnRedirectDowngrade above; the initial URL the user entered may not
// be the one that actually worked (e.g. it force-redirects to the other
// scheme), and the caller needs to persist whichever one actually succeeded.
export async function login(
  serverUrl: string, username: string, password: string, proxyHeaders: ProxyHeader[] = []
): Promise<{ token: string; serverUrl: string }> {
  const base = serverUrl.replace(/\/$/, '');
  const body = new URLSearchParams({ username, password, remember_me: 'false' });
  const headers = {
    ...headersToRecord(proxyHeaders),
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  const attempt = (b: string) => fetchWithTimeout(`${b}/api/auth/token`, { method: 'POST', headers, body: body.toString() });

  let res = await attempt(base);
  let resolvedBase = base;
  if (res.status === 405) {
    const flipped = flipUrlScheme(base);
    if (flipped) {
      const retryRes = await attempt(flipped);
      if (retryRes.status !== 405) {
        res = retryRes;
        resolvedBase = flipped;
      }
    }
  }

  if (!res.ok) {
    const refused = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
    const LoginError = refused ? LoginRefusedError : Error;
    const text = await res.text().catch(() => '');
    let parsed: { detail?: unknown } | undefined;
    let isJson = true;
    try {
      parsed = JSON.parse(text);
    } catch {
      isJson = false;
    }

    if (isJson && typeof parsed?.detail === 'string') {
      // A real message from Mealie itself -- e.g. "User is locked out"
      // after too many failed attempts (HTTP 423).
      throw new LoginError(parsed.detail);
    }
    if (isJson) {
      // Valid JSON but no usable detail -- this is what Mealie's own auth
      // handler returns for a plain wrong username/password (a bare 401
      // with no detail message), so keep the friendly, expected message.
      throw new LoginError('Invalid username or password');
    }
    // Not JSON at all -- this response didn't come from Mealie's own auth
    // handler, which always returns JSON. Most likely something in front
    // of the server (a reverse proxy, WAF, or load balancer) rejected the
    // request before Mealie ever saw it -- e.g. a missing/wrong proxy
    // header, an IP allowlist, or a block page. Showing "invalid username
    // or password" here would be actively misleading, since the actual
    // credentials were never checked.
    throw new LoginError(`${res.status}: ${errorBody(text) || res.statusText}`);
  }
  const data = await res.json();
  return { token: data.access_token as string, serverUrl: resolvedBase };
}

export interface AppInfo {
  version: string;
  enableOidc: boolean;
  oidcProviderName: string;
  allowPasswordLogin: boolean;
  // Mealie's OIDC_AUTO_REDIRECT: the admin wants everyone on SSO. Absent on
  // servers that don't report it, which reads as false.
  oidcRedirect?: boolean;
}

// Unauthenticated -- used on ConnectScreen before any token exists, so it
// can show password fields, an OIDC login button, or both, matching
// whatever the server actually supports (confirmed against Mealie's own
// /api/app/about route and AppInfo schema). Fails soft (returns null) for
// older/unreachable servers rather than blocking the password-login path
// that already worked before this existed.
export async function getAppInfo(serverUrl: string, proxyHeaders: ProxyHeader[] = []): Promise<AppInfo | null> {
  const base = serverUrl.replace(/\/$/, '');
  try {
    const res = await fetchWithTimeout(`${base}/api/app/about`, { headers: headersToRecord(proxyHeaders) });
    if (!res.ok) return null;
    return await res.json() as AppInfo;
  } catch {
    return null;
  }
}

// Mealie's /api/households/* routes (meal plans, shopping lists, cookbooks
// -- core features this app depends on) were introduced in v2.0.0,
// confirmed by diffing Mealie's own route tree across tags; anything older
// can't support large parts of this app. Returns false (no warning) for
// anything that doesn't parse as a leading x.y version, e.g. a "develop"/
// nightly build string, rather than risking a false alarm on an
// unrecognized format.
const MIN_SUPPORTED_MAJOR_VERSION = 2;

export function isOldMealieVersion(version: string | undefined): boolean {
  if (!version) return false;
  const match = /^v?(\d+)\./.exec(version.trim());
  if (!match) return false;
  return parseInt(match[1], 10) < MIN_SUPPORTED_MAJOR_VERSION;
}

// Mealie's own OIDC flow is designed only for its first-party web app: the
// provider's redirect_uri is fixed to Mealie's own {serverUrl}/login (see
// Mealie's OIDC docs -- custom schemes aren't supported), where its SPA
// detects the ?code=&state= callback and completes the exchange itself.
// Rather than reimplementing that exchange, the app lets the real flow run
// untouched inside a WebView, then confirms the resulting session
// server-side -- see OidcLoginModal.tsx for the detection strategy and why
// it deliberately never reads the session cookie directly (cookie
// mechanics differ across Mealie versions; the earlier cookie-reading
// approach failed in the field).
export const OIDC_LOGIN_PATH = '/api/auth/oauth';

// Native OIDC (Mealie v3.23.0+, #7804) -- the flow Mealie added for mobile
// apps, and now the primary path: the app runs its own PKCE authorization
// request in the system browser (Custom Tabs), catches the code at this
// redirect URI, and Mealie exchanges it server-side. No cookies, no
// WebView, and passkeys work (they don't inside a WebView). The admin has
// to register this redirect URI on the OIDC client at their provider --
// that's the access control. It contains a period on purpose: Google only
// accepts custom-scheme redirects of the reverse-domain form.
export const OIDC_NATIVE_REDIRECT_URI = 'com.voriseklabs.mealiego:/oauth/callback';

export interface NativeOidcConfig {
  authorization_endpoint: string;
  client_id: string;
  scope: string;
}

// Unauthenticated. Resolves null when the server can't do the native flow
// (older than v3.23.0, OIDC not configured, or anything unexpected), so the
// caller falls back to the WebView flow.
export async function getNativeOidcConfig(serverUrl: string, proxyHeaders: ProxyHeader[] = []): Promise<NativeOidcConfig | null> {
  try {
    const res = await fetchWithTimeout(`${serverUrl}/api/auth/oauth/native/config`, {
      headers: { ...headersToRecord(proxyHeaders), Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (typeof data?.authorization_endpoint !== 'string' || typeof data?.client_id !== 'string') return null;
    return { authorization_endpoint: data.authorization_endpoint, client_id: data.client_id, scope: data.scope || 'openid email profile' };
  } catch {
    return null;
  }
}

export async function exchangeNativeOidcCode(
  serverUrl: string,
  proxyHeaders: ProxyHeader[],
  body: { code: string; code_verifier: string; redirect_uri: string; nonce: string },
): Promise<string> {
  const res = await fetchWithTimeout(`${serverUrl}/api/auth/oauth/native/token`, {
    method: 'POST',
    headers: { ...headersToRecord(proxyHeaders), 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${res.status}: ${errorBody(await res.text().catch(() => res.statusText))}`);
  const data = await res.json();
  if (typeof data?.access_token !== 'string') throw new Error('The server did not return a token.');
  return data.access_token;
}

// Media endpoints take the recipe UUID (recipe.id), NOT the slug —
// passing a slug returns a 422 UUID-parse error from the server.
// `version` busts the RN Image cache after a new image is uploaded.
//
// Mealie writes three files per recipe image: tiny (600x600 crop, or an
// unscaled 300x300 cut from the middle on older servers), min (up to
// 1024px since v3, full size on older servers) and original (up to 2048px, or
// whatever was uploaded on older servers). Lists use the small one.
export type RecipeImageSize = 'tiny-original' | 'min-original' | 'original';

export function recipeImageUrl(
  serverUrl: string, recipeId: string, version?: string, size: RecipeImageSize = 'original',
): string {
  const base = `${serverUrl}/api/media/recipes/${recipeId}/images/${size}.webp`;
  return version ? `${base}?v=${encodeURIComponent(version)}` : base;
}

export function recipeImageSource(
  serverUrl: string, token: string, recipeId: string, version?: string, size?: RecipeImageSize,
) {
  return {
    uri: recipeImageUrl(serverUrl, recipeId, version, size),
    headers: { Authorization: `Bearer ${token}` },
  };
}

export function recipeAssetUrl(serverUrl: string, recipeId: string, fileName: string): string {
  return `${serverUrl}/api/media/recipes/${recipeId}/assets/${encodeURIComponent(fileName)}`;
}

export const api = {
  getSelf: () =>
    request<UserProfile>('/api/users/self'),

  // Refresh a still-valid JWT for a new one with a fresh expiry.
  // Only works while the current token is still valid — an already-expired
  // token can't be refreshed (the server must decode it to issue a new one).
  //
  // Mealie v3.25.0 (#8200) removed `GET /api/auth/refresh` and made it a
  // POST -- announced as a breaking change for app developers. Every app
  // version before 1.9.1 still sent GET, so on v3.25+ the refresh silently
  // failed and sessions died at TOKEN_TIME (default 48h). POST first, GET
  // as the fallback for older servers. Deliberately NOT routed through
  // request(): that treats any 405 as a redirect downgrade and retries on
  // the other http/https scheme, which isn't what a 405 means here.
  refreshToken: async (): Promise<{ access_token: string }> => {
    const [serverUrl, token, proxyHeaders] = await Promise.all([getServerUrl(), getToken(), getProxyHeaders()]);
    const headers = { ...headersToRecord(proxyHeaders), Accept: 'application/json', Authorization: `Bearer ${token}` };
    const readToken = async (r: Response): Promise<{ access_token: string } | null> => {
      if (!r.ok) return null;
      try {
        const data = await r.json();
        return typeof data?.access_token === 'string' ? data : null;
      } catch {
        return null;
      }
    };
    const res = await fetchWithTimeout(`${serverUrl}/api/auth/refresh`, { method: 'POST', headers });
    if (res.status === 401) throw unauthorized();
    const fromPost = await readToken(res);
    if (fromPost) return fromPost;
    // Pre-v3.25 servers answer the POST with 405 (both the GET-only API route
    // and the SPA's static mount reject it), but a reverse proxy may say
    // something else, so any non-401 failure tries GET. On v3.25+ a GET is
    // answered 200 with the SPA's HTML shell (checked on a live v3.32.0
    // server), so only a JSON body carrying access_token counts as success.
    const legacy = await fetchWithTimeout(`${serverUrl}/api/auth/refresh`, { method: 'GET', headers });
    if (legacy.status === 401) throw unauthorized();
    const fromGet = await readToken(legacy);
    if (fromGet) return fromGet;
    throw new Error(`refresh failed: POST ${res.status}, GET ${legacy.status}`);
  },

  // Favorites & ratings (per-user; distinct from the recipe's own aggregate rating)
  getFavoriteRecipeIds: (userId: string) =>
    request<{ ratings: UserRatingSummary[] }>(`/api/users/${userId}/favorites`)
      .then(r => new Set(r.ratings.map(x => x.recipeId))),

  addFavorite: (userId: string, slug: string) =>
    request<void>(`/api/users/${userId}/favorites/${slug}`, { method: 'POST' }),

  removeFavorite: (userId: string, slug: string) =>
    request<void>(`/api/users/${userId}/favorites/${slug}`, { method: 'DELETE' }),

  // The signed-in user's own rating. Mealie answers 404 when they haven't rated
  // the recipe, which is a normal "no rating" here.
  getOwnRating: (recipeId: string): Promise<number> =>
    request<UserRatingSummary>(`/api/users/self/ratings/${recipeId}`)
      .then(r => r.rating ?? 0)
      .catch(e => {
        if (e instanceof Error && e.message.startsWith('404')) return 0;
        throw e;
      }),

  // Ratings are per user. Writing `rating` through PUT /api/recipes/{slug} does
  // nothing: Mealie replaces it with the average of the users' ratings on save
  // (calculate_rating in db/models/recipe/recipe.py, same in v2.0.0 and v3.33).
  // 0 clears the rating; null would mean "leave unchanged".
  setOwnRating: (userId: string, slug: string, rating: number) =>
    request<void>(`/api/users/${userId}/ratings/${slug}`, {
      method: 'POST',
      body: JSON.stringify({ rating }),
    }),

  // Recipe share tokens (public links)
  getShareTokens: (recipeId: string) =>
    request<RecipeShareToken[]>(`/api/shared/recipes?recipe_id=${recipeId}`),

  createShareToken: (recipeId: string, expiresAt?: string) =>
    request<RecipeShareToken>('/api/shared/recipes', {
      method: 'POST',
      body: JSON.stringify({
        recipeId,
        expiresAt: expiresAt ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      }),
    }),

  deleteShareToken: (id: string) =>
    request<void>(`/api/shared/recipes/${id}`, { method: 'DELETE' }),

  // Recipes
  getRecipes: (params?: RecipeQueryParams) =>
    request<PaginatedResponse<RecipeSummary>>(`/api/recipes?${buildRecipeQuery(params)}`),

  getRecipe: (slug: string) =>
    request<Recipe>(`/api/recipes/${slug}`),

  // Current Mealie versions moved this from the old flat "/create-url" path
  // to "/create/url" (grouped alongside the streaming and bulk URL-import
  // variants) -- the old path now gets matched by the /recipes/{slug} route
  // instead (treating "create-url" as a slug), which doesn't support POST,
  // hence a 405 rather than a 404.
  createRecipeFromUrl: async (url: string, options?: ImportOptions): Promise<string> => {
    const body = JSON.stringify({ url });
    const slug = await streamRecipeImport('/api/recipes/create/url/stream', body, options);
    if (slug !== null) return slug;
    // Pre-v3.13.0 server. request() also brings the 405 redirect-downgrade retry.
    try {
      return await request<string>('/api/recipes/create/url', { method: 'POST', body, timeoutMs: 0 });
    } catch (e) {
      throw asImportError(e);
    }
  },

  // Mealie's unified AI import (v3.23.0+): any combination of a URL, pasted
  // text and photos in one request. A video URL is transcribed when the
  // group's audio provider is set up. On older servers only the deprecated
  // photos-only /create/image route exists, so a link or text can't be sent.
  createRecipeWithAi: async (input: AiImportInput, options?: ImportOptions): Promise<string> => {
    const form = new FormData();
    if (input.url) form.append('url', input.url);
    if (input.content) form.append('content', input.content);
    if (input.translateLanguage) form.append('translateLanguage', input.translateLanguage);
    input.images.forEach((uri, i) => form.append('images', imageFormPart(uri, i)));
    const slug = await streamRecipeImport('/api/recipes/create/ai/stream', form, options);
    if (slug !== null) return slug;
    if (input.url || input.content) throw new AiImportUnsupportedError('AI import of links or text needs Mealie v3.23.0+');
    try {
      return await api.createRecipeFromImages(input.images, input.translateLanguage);
    } catch (e) {
      throw asImportError(e);
    }
  },

  // Recipes whose source URL is exactly `url`, newest first. Mealie stores the
  // submitted URL as org_url on both URL and AI imports. Uses the snake_case
  // column name, which the query filter accepts as-is.
  findRecipesByOrgUrl: async (url: string): Promise<RecipeSummary[]> => {
    // The query filter delimits values with double quotes and has no escape.
    if (url.includes('"')) return [];
    const q = new URLSearchParams({
      perPage: '10', orderBy: 'created_at', orderDirection: 'desc', queryFilter: `org_url="${url}"`,
    });
    const res = await request<PaginatedResponse<RecipeSummary>>(`/api/recipes?${q.toString()}`);
    return res.items;
  },

  getNewestRecipe: async (): Promise<RecipeSummary | null> => {
    const res = await request<PaginatedResponse<RecipeSummary>>(
      '/api/recipes?perPage=1&orderBy=created_at&orderDirection=desc'
    );
    return res.items[0] ?? null;
  },

  // null on servers that predate in-app AI provider settings (v3.19.0).
  getGroupAiSettings: async (): Promise<GroupAiSettings | null> => {
    const group = await request<{ aiProviderSettings?: GroupAiSettings | null }>('/api/groups/self');
    return group.aiProviderSettings ?? null;
  },

  // After an ImportConnectionError: poll for the recipe Mealie went on to save.
  // With a source URL it matches on that; without one (text/photos only) it
  // takes the newest recipe not in `knownIds`, which could in principle pick up
  // someone else's recipe created at the same moment.
  waitForImportedRecipe: async (opts: {
    orgUrl?: string;
    knownIds: string[];
    isCancelled: () => boolean;
    timeoutMs?: number;
    intervalMs?: number;
  }): Promise<RecipeSummary | null> => {
    const deadline = Date.now() + (opts.timeoutMs ?? 5 * 60_000);
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, opts.intervalMs ?? 5000));
      if (opts.isCancelled()) return null;
      try {
        const candidates = opts.orgUrl
          ? await api.findRecipesByOrgUrl(opts.orgUrl)
          : [await api.getNewestRecipe()].filter((r): r is RecipeSummary => r !== null);
        const found = candidates.find(r => !opts.knownIds.includes(r.id));
        if (found) return found;
      } catch {
        // Still offline -- keep waiting.
      }
    }
    return null;
  },

  createRecipe: (name: string) =>
    request<string>('/api/recipes', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  updateRecipe: (slug: string, data: Partial<Recipe>) =>
    request<Recipe>(`/api/recipes/${slug}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deleteRecipe: (slug: string) =>
    request<void>(`/api/recipes/${slug}`, { method: 'DELETE' }),

  // Recipe image (multipart) — returns { image: <newVersion> }
  updateRecipeImage: (slug: string, fileUri: string) => {
    const extension = extensionFromUri(fileUri);
    const form = new FormData();
    form.append('image', {
      uri: fileUri,
      name: `image.${extension}`,
      type: mimeTypeForExtension(extension),
    } as unknown as Blob);
    form.append('extension', extension);
    return requestMultipart<{ image: string }>(`/api/recipes/${slug}/image`, 'PUT', form);
  },

  // Recipe attachment (multipart)
  uploadRecipeAsset: (slug: string, fileUri: string, name: string) => {
    const extension = extensionFromUri(fileUri);
    const form = new FormData();
    form.append('file', {
      uri: fileUri,
      name: `${name}.${extension}`,
      type: mimeTypeForExtension(extension),
    } as unknown as Blob);
    form.append('name', name);
    form.append('icon', assetIconForExtension(extension));
    form.append('extension', extension);
    return requestMultipart<{ name: string; icon: string; fileName: string }>(
      `/api/recipes/${slug}/assets`, 'POST', form
    );
  },

  // Meal plans
  getMealPlans: (startDate?: string, endDate?: string) => {
    const q = new URLSearchParams({ perPage: '100' });
    if (startDate) q.set('start_date', startDate);
    if (endDate) q.set('end_date', endDate);
    return request<PaginatedResponse<MealPlanEntry>>(`/api/households/mealplans?${q}`);
  },

  getTodayMeals: () =>
    request<MealPlanEntry[]>('/api/households/mealplans/today'),

  createMealPlan: (data: CreateMealPlanEntry) =>
    request<MealPlanEntry>('/api/households/mealplans', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  deleteMealPlan: (id: number) =>
    request<void>(`/api/households/mealplans/${id}`, { method: 'DELETE' }),

  // Shopping lists
  getShoppingLists: () =>
    request<PaginatedResponse<ShoppingList>>('/api/households/shopping/lists?perPage=50'),

  getShoppingList: (id: string) =>
    request<ShoppingListWithItems>(`/api/households/shopping/lists/${id}`),

  createShoppingList: (name: string) =>
    request<ShoppingList>('/api/households/shopping/lists', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  deleteShoppingList: (id: string) =>
    request<void>(`/api/households/shopping/lists/${id}`, { method: 'DELETE' }),

  // Mealie 3.x answers both of these with a wrapper of created/updated/deleted items rather than the
  // item itself; normalizeItemChanges reads that (or an older server's plain item) into one shape.
  addShoppingItem: async (shoppingListId: string, note: string, quantity?: number, labelId?: string): Promise<ShoppingItemChanges> =>
    normalizeItemChanges(await request<unknown>('/api/households/shopping/items', {
      method: 'POST',
      body: JSON.stringify({
        shoppingListId,
        note,
        isFood: false,
        checked: false,
        ...(quantity ? { quantity } : {}),
        ...(labelId ? { labelId } : {}),
      }),
    }), 'created'),

  updateShoppingItem: async (itemId: string, data: Partial<ShoppingListItem>): Promise<ShoppingItemChanges> =>
    normalizeItemChanges(await request<unknown>(`/api/households/shopping/items/${itemId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }), 'updated'),

  deleteShoppingItem: (itemId: string) =>
    request<void>(`/api/households/shopping/items/${itemId}`, { method: 'DELETE' }),

  // Cookbooks
  getCookbooks: () =>
    request<PaginatedResponse<Cookbook>>('/api/households/cookbooks?perPage=50'),

  createCookbook: (data: CookbookInput) =>
    request<Cookbook>('/api/households/cookbooks', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateCookbook: (id: string, data: CookbookInput) =>
    request<Cookbook>(`/api/households/cookbooks/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deleteCookbook: (id: string) =>
    request<void>(`/api/households/cookbooks/${id}`, { method: 'DELETE' }),

  // Organizers (tags, categories)
  // perPage -1 means "all of them" to Mealie (it interprets -1 as get_all, with
  // no cap — present since v2.0.0). These populate the filter picker, so a fixed
  // cap here (200 for organizers, 1000 for foods) silently dropped options off
  // the end of the list on a large library, with no way for the user to tell
  // anything was missing.
  getTags: () =>
    request<PaginatedResponse<RecipeTag>>('/api/organizers/tags?perPage=-1'),

  getCategories: () =>
    request<PaginatedResponse<RecipeCategory>>('/api/organizers/categories?perPage=-1'),

  getTools: () =>
    request<PaginatedResponse<RecipeTool>>('/api/organizers/tools?perPage=-1'),

  getFoods: (search?: string) => {
    const q = new URLSearchParams({ perPage: search ? '50' : '-1', orderBy: 'name', orderDirection: 'asc' });
    if (search) q.set('search', search);
    return request<PaginatedResponse<RecipeFood>>(`/api/foods?${q}`);
  },

  createFood: (data: CreateFoodInput) =>
    request<RecipeFood>('/api/foods', { method: 'POST', body: JSON.stringify(data) }),

  updateFood: (id: string, data: RecipeFood) =>
    request<RecipeFood>(`/api/foods/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  getUnits: (search?: string) => {
    const q = new URLSearchParams({ perPage: search ? '50' : '200', orderBy: 'name', orderDirection: 'asc' });
    if (search) q.set('search', search);
    return request<PaginatedResponse<RecipeUnit>>(`/api/units?${q}`);
  },

  createUnit: (data: CreateUnitInput) =>
    request<RecipeUnit>('/api/units', { method: 'POST', body: JSON.stringify(data) }),

  updateUnit: (id: string, data: RecipeUnit) =>
    request<RecipeUnit>(`/api/units/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  // Turns freeform ingredient text into structured quantity/unit/food guesses
  // with a confidence score per line. "nlp" is Mealie's own bundled parser —
  // unlike AI image/URL features, this needs no external provider configured
  // and works on any self-hosted server out of the box.
  parseIngredients: (ingredients: string[], parser: 'nlp' | 'brute' = 'nlp') =>
    request<ParsedIngredient[]>('/api/parser/ingredients', {
      method: 'POST',
      body: JSON.stringify({ parser, ingredients }),
      timeoutMs: 0,
    }),

  // Multipart image-to-recipe creation. Requires the server's group to have
  // an AI provider configured (OpenAI-compatible) -- callers must catch and
  // handle the "not enabled" error gracefully, this is not available on a
  // default/unconfigured Mealie install.
  createRecipeFromImages: (imageUris: string[], translateLanguage?: string) => {
    const form = new FormData();
    imageUris.forEach((uri, i) => form.append('images', imageFormPart(uri, i)));
    const q = translateLanguage ? `?translateLanguage=${encodeURIComponent(translateLanguage)}` : '';
    return requestMultipart<string>(`/api/recipes/create/image${q}`, 'POST', form);
  },

  // Comments
  getComments: (slug: string) =>
    request<RecipeComment[]>(`/api/recipes/${slug}/comments`),

  // Comments live under a top-level /api/comments router, NOT nested under
  // /api/recipes -- confirmed against Mealie's actual router registration
  // (`APIRouter(prefix="/comments", ...)`), which only mounts a GET for
  // listing a recipe's comments under /api/recipes/{slug}/comments (see
  // getComments above); create/delete are both under /api/comments itself.
  // The old /api/recipes/comments path here doesn't exist on any Mealie
  // version and would 404/405 every time -- this was never exercised
  // against a live server before shipping.
  addComment: (recipeId: string, text: string) =>
    request<RecipeComment>('/api/comments', {
      method: 'POST',
      body: JSON.stringify({ recipeId, text }),
    }),

  deleteComment: (commentId: string) =>
    request<void>(`/api/comments/${commentId}`, { method: 'DELETE' }),

  // Shopping labels
  getShoppingLabels: () =>
    // Labels live under /api/groups/labels (confirmed against Mealie v3.29's OpenAPI). The old
    // /api/households/shopping/labels does not exist: the server answers it with its web page,
    // json() fails, and the screen swallowed that, so grouping silently never turned on.
    request<PaginatedResponse<ShoppingLabel>>('/api/groups/labels?perPage=100'),

  // Add one or more recipes' ingredients to a shopping list in a single request.
  // The endpoint takes a JSON array even for one recipe — omitting
  // recipeIngredients lets the server pull each recipe's full ingredient list itself.
  // `scale` multiplies every ingredient quantity (2 = double the recipe).
  // Or one number per recipe id.
  addRecipesToShoppingList: (listId: string, recipeIds: string[], scale: number | Record<string, number> = 1) =>
    request<ShoppingListWithItems>(`/api/households/shopping/lists/${listId}/recipe`, {
      method: 'POST',
      body: JSON.stringify(recipeIds.map(recipeId => ({ recipeId, recipeIncrementQuantity: typeof scale === 'number' ? scale : scale[recipeId] ?? 1 }))),
    }),

  // Removes (or decrements, if the recipe was added more than once) exactly
  // the ingredients this recipe contributed to the list -- confirmed against
  // Mealie's own route (`POST .../lists/{id}/recipe/{recipe_id}/delete`,
  // NOT the deprecated singular add route of a similar shape) and its
  // `ShoppingListRemoveRecipeParams` schema (`recipeDecrementQuantity`).
  removeRecipeFromShoppingList: (listId: string, recipeId: string, decrementQuantity = 1) =>
    request<ShoppingListWithItems>(`/api/households/shopping/lists/${listId}/recipe/${recipeId}/delete`, {
      method: 'POST',
      body: JSON.stringify({ recipeDecrementQuantity: decrementQuantity }),
    }),

  // "What can I make?" — suggests recipes from foods/tools you have on hand.
  getRecipeSuggestions: (params: { foods?: string[]; tools?: string[]; limit?: number }) => {
    const q = new URLSearchParams();
    q.set('limit', String(params.limit ?? 20));
    params.foods?.forEach(f => q.append('foods', f));
    params.tools?.forEach(t => q.append('tools', t));
    return request<{ items: RecipeSuggestion[] }>(`/api/recipes/suggestions?${q}`);
  },

  // Get a random recipe (two requests: first to get total pages, second to fetch random page).
  // Accepts the same filter/cookbook params as getRecipes to scope the pick.
  getRandomRecipe: async (params?: Omit<RecipeQueryParams, 'page' | 'perPage'>): Promise<RecipeSummary | null> => {
    const first = await request<PaginatedResponse<RecipeSummary>>(`/api/recipes?${buildRecipeQuery({ ...params, page: 1, perPage: 1 })}`);
    if (!first.total) return null;
    const randomPage = Math.ceil(Math.random() * first.total_pages);
    const data = await request<PaginatedResponse<RecipeSummary>>(`/api/recipes?${buildRecipeQuery({ ...params, page: randomPage, perPage: 1 })}`);
    return data.items[0] ?? null;
  },
};
