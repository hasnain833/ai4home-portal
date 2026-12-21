// AI4Home's own Salesforce org, connected by the Super Admin. Builders' orgs live in SalesforceConnection.
import prisma from "./prisma.js";
import { encrypt, decryptSafe } from "./crypto.js";
import { SalesforceClient, withRenewalLock } from "../services/salesforce-service.js";

const CONNECTION_KEY = "platform.salesforce";
const SETTINGS_KEY = "platform.salesforce.settings";
const SYNC_KEY = "platform.salesforce.sync";
// SyncLog has no company relation; this id keeps the platform org's history apart.
export const PLATFORM_SYNC_LOG_ID = "platform";
// Salesforce doesn't say when an access token expires; the org default session is 2 hours.
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000;

const read = async (key, db = prisma) => (await db.platformSetting.findUnique({ where: { key } }))?.value || null;
const write = (key, value, db = prisma) =>
  value === null
    ? db.platformSetting.deleteMany({ where: { key } })
    : db.platformSetting.upsert({ where: { key }, create: { key, value }, update: { value } });

export const appCredentials = () => ({ clientId: process.env.SALESFORCE_CLIENT_ID, clientSecret: process.env.SALESFORCE_CLIENT_SECRET });

export const platformSalesforceConnection = () => read(CONNECTION_KEY);

export async function savePlatformSalesforceConnection({ tokens, environment, identity, connectedBy }) {
  await write(CONNECTION_KEY, {
    instanceUrl: tokens.instance_url,
    accessToken: encrypt(tokens.access_token),
    refreshToken: encrypt(tokens.refresh_token),
    tokenExpiresAt: new Date(Date.now() + TOKEN_TTL_MS).toISOString(),
    environment,
    identity,
    connectedBy: connectedBy || null,
    connectedAt: new Date().toISOString(),
    error: null,
  });
}

export const clearPlatformSalesforceConnection = () => write(CONNECTION_KEY, null);

/** Sync is off until the Super Admin has checked access and the status mapping. */
export async function platformSalesforceSettings() {
  return { enabled: false, statusMap: {}, ...((await read(SETTINGS_KEY)) || {}) };
}
export const savePlatformSalesforceSettings = (value) => write(SETTINGS_KEY, value);

export const platformSalesforceSyncState = async () => (await read(SYNC_KEY)) || {};
export const savePlatformSalesforceSyncState = (value) => write(SYNC_KEY, value);

export class PlatformSalesforceError extends Error {}

/** A ready client for AI4Home's org, refreshing the token when it's due. Throws when it needs reconnecting. */
export async function platformSalesforceClient() {
  let conn = await platformSalesforceConnection();
  if (!conn) throw new PlatformSalesforceError("Salesforce isn't connected.");
  if (Date.now() > new Date(conn.tokenExpiresAt).getTime() - 5 * 60 * 1000) {
    const stale = conn.accessToken;
    try {
      conn = await withRenewalLock("platform", async (tx) => {
        const latest = await read(CONNECTION_KEY, tx);
        if (!latest) throw new Error("Salesforce was disconnected");
        if (latest.accessToken !== stale) return latest; // another request renewed it while this one waited
        const refreshed = await SalesforceClient.refreshAccessToken({
          ...appCredentials(),
          refreshToken: decryptSafe(latest.refreshToken),
          environment: latest.environment,
        });
        const renewed = {
          ...latest,
          accessToken: encrypt(refreshed.access_token),
          refreshToken: refreshed.refresh_token ? encrypt(refreshed.refresh_token) : latest.refreshToken,
          instanceUrl: refreshed.instance_url || latest.instanceUrl,
          tokenExpiresAt: new Date(Date.now() + TOKEN_TTL_MS).toISOString(),
          error: null,
        };
        await write(CONNECTION_KEY, renewed, tx);
        return renewed;
      });
    } catch (error) {
      const message = "Salesforce refused to renew access. Disconnect and connect again.";
      const latest = await platformSalesforceConnection();
      // Never put old tokens back over a newer connection.
      if (latest?.accessToken === stale) await write(CONNECTION_KEY, { ...latest, error: message });
      console.error("[Platform Salesforce] Token refresh failed:", error.message);
      throw new PlatformSalesforceError(message);
    }
  }
  return new SalesforceClient(conn.instanceUrl, decryptSafe(conn.accessToken));
}
