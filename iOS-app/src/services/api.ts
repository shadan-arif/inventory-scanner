import axios from "axios";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { scannerLogger } from "./logger";

// Set EXPO_PUBLIC_API_BASE_URL in .env to point at the shared Next.js API.
// Expo exposes EXPO_PUBLIC_* values in both iOS and Android bundles.
console.log(
  "EXPO API URL:",
  process.env.EXPO_PUBLIC_API_BASE_URL
);

export const DEFAULT_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL || "https://192.168.0.81:9000";
export let BASE_URL = DEFAULT_BASE_URL;

const URL_KEY = "lams_api_base_url";
const TOKEN_KEY = "lams_session_jwt";
const USER_KEY = "lams_session_user";
const LAST_ACTIVE_KEY = "lams_last_active_ts";
let sessionToken: string | null = null;

async function readStoredUrl(): Promise<string | null> {
  if (Platform.OS === "web") return typeof localStorage === "undefined" ? null : localStorage.getItem(URL_KEY);
  return SecureStore.getItemAsync(URL_KEY);
}

async function writeStoredUrl(url: string) {
  if (Platform.OS === "web") { localStorage.setItem(URL_KEY, url); return; }
  await SecureStore.setItemAsync(URL_KEY, url);
}

async function removeStoredUrl() {
  if (Platform.OS === "web") { localStorage.removeItem(URL_KEY); return; }
  await SecureStore.deleteItemAsync(URL_KEY);
}

export function getCurrentBaseUrl(): string {
  return BASE_URL;
}

export function setApiBaseUrl(newUrl: string): string {
  const sanitized = newUrl.trim().replace(/\/+$/, "");
  BASE_URL = sanitized;
  api.defaults.baseURL = sanitized;
  console.log("Updated API BASE_URL to:", sanitized);
  return sanitized;
}

export async function initApiBaseUrl(): Promise<string> {
  try {
    const savedUrl = await readStoredUrl();
    if (savedUrl) {
      setApiBaseUrl(savedUrl);
    }
  } catch (err) {
    console.warn("Failed to read stored API URL:", err);
  }
  return BASE_URL;
}

export async function saveAndApplyBaseUrl(newUrl: string): Promise<string> {
  const sanitized = setApiBaseUrl(newUrl);
  await writeStoredUrl(sanitized);
  return sanitized;
}

export async function resetBaseUrlToDefault(): Promise<string> {
  setApiBaseUrl(DEFAULT_BASE_URL);
  await removeStoredUrl();
  return DEFAULT_BASE_URL;
}

export async function fetchRemoteBaseUrl(): Promise<string | null> {
  try {
    const response = await api.get("/api/settings/api-url", { timeout: 4000 });
    if (response.data?.success && response.data?.url) {
      const remoteUrl = response.data.url;
      if (remoteUrl && remoteUrl !== BASE_URL) {
        await saveAndApplyBaseUrl(remoteUrl);
      }
      return remoteUrl;
    }
  } catch (err) {
    // If not reachable or error, keep current URL
    console.log("Remote URL fetch skipped/failed:", err);
  }
  return null;
}

export async function updateRemoteBaseUrl(newUrl: string): Promise<string> {
  const sanitized = newUrl.trim().replace(/\/+$/, "");
  const response = await api.put("/api/settings/api-url", { url: sanitized });
  if (!response.data?.success) {
    throw new Error(response.data?.message || "Failed to update central API URL");
  }
  await saveAndApplyBaseUrl(sanitized);
  return sanitized;
}

async function readStoredToken() {
  if (Platform.OS === "web") return typeof localStorage === "undefined" ? null : localStorage.getItem(TOKEN_KEY);
  return SecureStore.getItemAsync(TOKEN_KEY);
}

async function writeStoredToken(token: string) {
  if (Platform.OS === "web") { localStorage.setItem(TOKEN_KEY, token); return; }
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

async function removeStoredToken() {
  if (Platform.OS === "web") { localStorage.removeItem(TOKEN_KEY); return; }
  await SecureStore.deleteItemAsync(TOKEN_KEY);
}

async function readStoredUser(): Promise<User | null> {
  try {
    const raw = Platform.OS === "web"
      ? (typeof localStorage === "undefined" ? null : localStorage.getItem(USER_KEY))
      : await SecureStore.getItemAsync(USER_KEY);
    return raw ? JSON.parse(raw) as User : null;
  } catch {
    return null;
  }
}

async function writeStoredUser(user: User) {
  const raw = JSON.stringify(user);
  if (Platform.OS === "web") { localStorage.setItem(USER_KEY, raw); return; }
  await SecureStore.setItemAsync(USER_KEY, raw);
}

async function removeStoredUser() {
  if (Platform.OS === "web") { localStorage.removeItem(USER_KEY); return; }
  await SecureStore.deleteItemAsync(USER_KEY);
}

export const api = axios.create({ baseURL: BASE_URL, timeout: 15000, withCredentials: true, headers: { "Content-Type": "application/json" } });
api.interceptors.request.use(async (config) => {
  // [TIMING LOG] Record request start time for latency diagnostics
  (config as unknown as { _startTime?: number })._startTime = Date.now();
  if (Platform.OS !== "web") {
    const token = sessionToken ?? await readStoredToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
      config.headers.Cookie = `ws_session=${token}`;
    }
    scannerLogger.info("API:Request", `${config.method?.toUpperCase()} ${config.url}`, {
      params: config.params,
      baseURL: config.baseURL,
      hasToken: !!token,
      tokenPrefix: token ? token.substring(0, 20) + "..." : "(none)"
    });
  } else {
    scannerLogger.info("API:Request", `${config.method?.toUpperCase()} ${config.url}`, {
      params: config.params,
      baseURL: config.baseURL
    });
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    // [TIMING LOG] Compute client-side round-trip duration
    const start = (response.config as unknown as { _startTime?: number })._startTime;
    const durationMs = start ? Date.now() - start : null;
    if (durationMs !== null) {
      console.log(`[API:Timing] ${response.config.method?.toUpperCase()} ${response.config.url} -> ${response.status} (${durationMs} ms)`);
    }
    scannerLogger.info("API:Response", `${response.status} ${response.config.url}${durationMs !== null ? ` (${durationMs}ms)` : ""}`, {
      durationMs,
      data: response.data
    });
    return response;
  },
  (error) => {
    // [TIMING LOG] Compute client-side duration on failure
    const start = (error.config as unknown as { _startTime?: number } | undefined)?._startTime;
    const durationMs = start ? Date.now() - start : null;
    if (durationMs !== null) {
      console.log(`[API:Timing] ${error.config?.method?.toUpperCase()} ${error.config?.url} -> ERROR (${durationMs} ms): ${error.message}`);
    }
    scannerLogger.error("API:Error", `${error.config?.url || "Request"} failed${durationMs !== null ? ` (${durationMs}ms)` : ""}: ${error.message}`, {
      durationMs,
      status: error.response?.status,
      data: error.response?.data,
      url: error.config?.url
    });
    return Promise.reject(error);
  }
);

function cookieToken(value: unknown): string | null {
  const raw = Array.isArray(value) ? value.join(";") : String(value || "");
  return raw.match(/ws_session=([^;]+)/)?.[1] ?? null;
}

export function apiErrorMessage(error: unknown) {
  if (!axios.isAxiosError(error)) return error instanceof Error ? error.message : "An unexpected error occurred.";
  const serverMessage = error.response?.data?.message || error.response?.data?.error;
  if (serverMessage) return `HTTP ${error.response?.status}: ${serverMessage}`;
  if (error.response) return `HTTP ${error.response.status}: The server rejected the request.`;
  if (error.request) return `Could not reach ${BASE_URL}. Check that the API server is running and the configured URL is reachable.`;
  return error.message || "Unable to create the request.";
}

export async function login(code: string, password: string) {
  const response = await api.post("/api/auth/login", { code, password });
  const user = response.data.user as User;
  const token = response.data.token || cookieToken(response.headers["set-cookie"] ?? response.headers["Set-Cookie"]);
  // Browsers correctly store HttpOnly cookies, but do not expose Set-Cookie to JavaScript.
  if (!token && Platform.OS === "web") {
    // Marker only: the browser owns the HttpOnly ws_session cookie itself.
    sessionToken = "browser-cookie-session";
    await writeStoredToken(sessionToken);
    await writeStoredUser(user);
    return user;
  }
  if (!token) throw new Error("The server did not return a session token or cookie.");
  sessionToken = token;
  await writeStoredToken(token);
  await writeStoredUser(user);
  return user;
}
export async function restoreSession(): Promise<{ token: string | null; user: User | null }> {
  sessionToken = await readStoredToken();
  const user = await readStoredUser();
  return { token: sessionToken, user };
}
export async function restoreToken() { sessionToken = await readStoredToken(); return sessionToken; }
export async function clearToken() { sessionToken = null; await removeStoredToken(); await removeStoredUser(); }
export async function me() {
  const user = (await api.get("/api/auth/me")).data.user as User;
  if (user) await writeStoredUser(user);
  return user;
}
export async function logout() { try { await api.post("/api/auth/logout"); } finally { await clearToken(); } }

// ─── Last-activity timestamp (for idle auto-logout) ──────────────────────────

async function writeLastActive(ts: number) {
  const raw = String(ts);
  if (Platform.OS === "web") { localStorage.setItem(LAST_ACTIVE_KEY, raw); return; }
  await SecureStore.setItemAsync(LAST_ACTIVE_KEY, raw);
}

async function readLastActive(): Promise<number | null> {
  try {
    const raw = Platform.OS === "web"
      ? (typeof localStorage === "undefined" ? null : localStorage.getItem(LAST_ACTIVE_KEY))
      : await SecureStore.getItemAsync(LAST_ACTIVE_KEY);
    return raw ? Number(raw) : null;
  } catch {
    return null;
  }
}

async function removeLastActive() {
  if (Platform.OS === "web") { localStorage.removeItem(LAST_ACTIVE_KEY); return; }
  await SecureStore.deleteItemAsync(LAST_ACTIVE_KEY);
}

/** Call this whenever the user interacts with the app. */
export async function touchActivity() {
  await writeLastActive(Date.now());
}

/** Returns the epoch ms of the last recorded activity, or null. */
export async function getLastActive(): Promise<number | null> {
  return readLastActive();
}

/** Clears the stored activity timestamp (called on logout). */
export async function clearActivity() {
  await removeLastActive();
}

// ─── Session-timeout setting ──────────────────────────────────────────────────

export async function getSessionTimeout(): Promise<number> {
  try {
    const res = await api.get("/api/settings/session-timeout", { timeout: 5000 });
    if (res.data?.success) return Number(res.data.timeoutMinutes) || 10;
  } catch {
    // fall through to default
  }
  return 10;
}

export async function putSessionTimeout(minutes: number): Promise<number> {
  const res = await api.put("/api/settings/session-timeout", { timeoutMinutes: minutes });
  if (!res.data?.success) throw new Error(res.data?.message || "Failed to update timeout");
  return Number(res.data.timeoutMinutes);
}

export type Role = "ADMIN" | "EMPLOYEE";
export type User = { id: number; code: string; name: string; role: Role };
export type Item = { itemId: string; itemName: string; pricePL1: string; lastCost: string; defaultSupplier: string; defaultSupplierUnitId: string; defaultSupplierUnitQty: string };
export type Employee = User & { createdAt: string };
export type Sales = { last7Days: { qtySold: number }; last14Days: { qtySold: number }; last30Days: { qtySold: number } };

export async function getItem(itemId: string): Promise<Item> {
  const data = (await api.get("/api/item-search", { params: { itemSearch: itemId } })).data;
  if (!data.success || !data.data) throw new Error(data.message || "Item not found");
  const item = data.data;
  return { ...item, itemId: item.itemId || itemId, itemName: item.itemName || "", pricePL1: item.pricePL1 || item.price || "", lastCost: item.lastCost || "", defaultSupplier: item.defaultSupplier || "", defaultSupplierUnitId: item.defaultSupplierUnitId || "", defaultSupplierUnitQty: item.defaultSupplierUnitQty || "" };
}
export async function getMargin() { return Number((await api.get("/api/wholesale/settings")).data.margin ?? 35); }
export async function putMargin(margin: number) { return (await api.put("/api/wholesale/settings", { margin })).data; }
export async function getSales(itemId: string): Promise<Sales> { return (await api.get("/api/buyer-sales", { params: { itemId } })).data.sales; }
export async function saveItem(original: Item, item: Item) {
  // [TIMING LOG] Track total saveItem duration across parallel requests
  const saveStart = Date.now();
  const requests: Promise<unknown>[] = [];

  if (original.itemName !== item.itemName) {
    requests.push(
      api.post("/api/updateName", [{ action: "U", itemId: item.itemId, name: item.itemName.trim(), receiptAlias: item.itemName.trim(), nonReturnable: true }])
    );
  }
  if (original.pricePL1 !== item.pricePL1 || original.lastCost !== item.lastCost) {
    requests.push(
      api.post("/api/updatePriceV2", { zoneName: "Primary Zone", startDate: localDateTime(), itemId: item.itemId, price1: item.pricePL1, cost: item.lastCost || "0" })
    );
  }

  await Promise.all(requests);
  const saveDurationMs = Date.now() - saveStart;
  console.log(`[API:Timing] saveItem(${item.itemId}) completed in ${saveDurationMs} ms (${requests.length} request(s))`);
  scannerLogger.info("SaveItem:Timing", `saveItem(${item.itemId}) finished in ${saveDurationMs}ms`, {
    itemId: item.itemId,
    requestCount: requests.length,
    durationMs: saveDurationMs
  });
}
function localDateTime() { const d = new Date(); const p = (v: number) => String(v).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; }
export async function employees() { return (await api.get("/api/admin/employees")).data.employees as Employee[]; }
export async function addEmployee(payload: { name: string; code: string; password: string; role: Role }) { return api.post("/api/admin/employees", payload); }
export async function changePassword(id: number, password: string) { return api.patch(`/api/admin/employees/${id}`, { password }); }
export async function deleteEmployee(id: number) { return api.delete(`/api/admin/employees/${id}`); }
