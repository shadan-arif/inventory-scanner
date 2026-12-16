import https from "https";

/**
 * Shared HTTPS agent with keep-alive enabled so Next.js reuses TLS sockets
 * to Catapult WebOffice instead of performing a new handshake per request.
 */
export const catapultHttpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 20,
});
