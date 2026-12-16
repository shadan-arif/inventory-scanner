# Android / Mobile Save Latency & Timing Diagnostics

This document explains the modifications made to speed up item saves (name + price/cost updates) on the mobile app and to log exact request timings on both the Android/iOS client and the Next.js server.

---

## 1. Summary of Modifications

### A. Parallelized Name & Price Requests (`iOS-app/src/services/api.ts`)
- **Before:** `saveItem(original, item)` awaited `POST /api/updateName` completely before starting `POST /api/updatePriceV2`. Updating both name and price took `nameTime + priceTime`.
- **After:** `saveItem(original, item)` collects the needed requests into an array and runs them in parallel using `Promise.all(requests)`. Total save time is now `max(nameTime, priceTime)`.
- **No async/background save:** `saveItem` still waits for both requests to succeed before resolving, so errors are still surfaced immediately on the Edit screen.

### B. Client-Side Request Timing Logs (`iOS-app/src/services/api.ts`)
- Added `_startTime = Date.now()` in `api.interceptors.request.use`.
- In `api.interceptors.response.use` (both success and error handlers), computed `durationMs = Date.now() - start` and logged:
  - `console.log("[API:Timing] ...")` (visible in Metro / Expo terminal)
  - `scannerLogger.info(...)` / `scannerLogger.error(...)` (visible in the in-app **Scanner & App Diagnostics** logs modal)
- In `saveItem`, added `SaveItem:Timing` log showing total `saveItem` duration and number of requests sent.

### C. Shortened Post-Save Redirect Delay (`iOS-app/src/screens/Screens.tsx`)
- Reduced the `"Changes saved / Returning to scanner..."` modal `setTimeout` from `2500` ms to `800` ms so returning to the scanner is faster after a successful save.

### D. Shared HTTPS Keep-Alive Agent (`src/lib/catapultAgent.ts`)
- Created `catapultHttpsAgent` (`new https.Agent({ keepAlive: true, maxSockets: 20 })`).
- Passed `httpsAgent: catapultHttpsAgent` to `axios.post` in:
  - `src/app/api/updatePriceV2/route.ts`
  - `src/app/api/updateName/route.ts`
- **Why:** Setting `"Connection": "keep-alive"` in headers alone does not pool sockets in Node.js `axios`. Reusing the `https.Agent` avoids a fresh TLS handshake to `25deb.catapultweboffice.com` on every save.

### E. Server-Side Timing Logs (`src/app/api/updatePriceV2/route.ts` & `src/app/api/updateName/route.ts`)
- Added `routeStart` and `catapultStart` timestamps.
- Logs `[Timing] POST /api/updatePriceV2 -> <status> | catapult: <X>ms | total: <Y>ms` (and equivalent for `/api/updateName`, plus `FAILED` logs on error).

---

## 2. How to Read the Timing Logs

When you save an item on Android, compare the two logs:

1. **Next.js Server Terminal:**
   ```text
   [Timing] POST /api/updatePriceV2 -> 200 | catapult: 420ms | total: 425ms
   ```
   - `catapult`: Time spent waiting on `25deb.catapultweboffice.com`.
   - `total`: Time spent inside the Next.js route handler.

2. **Android / Metro Console & In-App Diagnostics Modal:**
   ```text
   [API:Timing] POST /api/updatePriceV2 -> 200 (18500 ms)
   [API:Timing] saveItem(12345) completed in 18505 ms (2 request(s))
   ```
   - **If `total` on Next.js is fast (e.g., `< 1000ms`) while `[API:Timing]` on Android is slow (e.g., `15000ms+`):** The bottleneck is between the Android device and the Next.js server (such as TLS/certificate negotiation, Wi-Fi/NetBird routing, IPv6 fallback, or Android OkHttp connection pooling).
   - **If `catapult` on Next.js is slow:** The bottleneck is upstream at Catapult WebOffice.

---

## 3. What to Comment Out in the Future (Cleanup Guide)

Every timing log block is marked with `// [TIMING LOG]` so you can find them all quickly by searching for `[TIMING LOG]`.

### 1. `iOS-app/src/services/api.ts`
- **Request interceptor:**
  Comment out:
  ```ts
  // [TIMING LOG] Record request start time for latency diagnostics
  (config as unknown as { _startTime?: number })._startTime = Date.now();
  ```
- **Response interceptor (success):**
  Comment out the `start` / `durationMs` / `console.log` lines, and optionally remove `(${durationMs}ms)` and `durationMs` from `scannerLogger.info(...)`.
- **Response interceptor (error):**
  Comment out the `start` / `durationMs` / `console.log` lines, and optionally remove `(${durationMs}ms)` and `durationMs` from `scannerLogger.error(...)`.
- **`saveItem` function:**
  Comment out:
  ```ts
  const saveStart = Date.now();
  ...
  const saveDurationMs = Date.now() - saveStart;
  console.log(`[API:Timing] saveItem(${item.itemId}) completed in ${saveDurationMs} ms (${requests.length} request(s))`);
  scannerLogger.info("SaveItem:Timing", ...);
  ```
  *(Keep `Promise.all(requests)` — that is a permanent performance improvement.)*

### 2. `src/app/api/updatePriceV2/route.ts`
- Comment out:
  - `const routeStart = Date.now();`
  - `const catapultStart = Date.now();`
  - `const catapultMs = ...; const totalMs = ...; console.log("[Timing] POST /api/updatePriceV2 ...");`
  - `const totalMs = Date.now() - routeStart;` in the `catch` block (and restore the plain `console.error` message if desired).
  *(Keep `httpsAgent: catapultHttpsAgent` — that is a permanent performance improvement.)*

### 3. `src/app/api/updateName/route.ts`
- Comment out:
  - `const routeStart = Date.now();`
  - `const catapultStart = Date.now();`
  - `const catapultMs = ...; const totalMs = ...; console.log("[Timing] POST /api/updateName ...");`
  - `const totalMs = Date.now() - routeStart;` in the `catch` block (and restore the plain `console.error` message if desired).
  *(Keep `httpsAgent: catapultHttpsAgent` — that is a permanent performance improvement.)*

### 4. `iOS-app/src/screens/Screens.tsx` (Optional)
- If you ever want the `"Changes saved"` modal to stay visible longer again, change `800` back to `2500` in the `save()` function's `setTimeout`.
