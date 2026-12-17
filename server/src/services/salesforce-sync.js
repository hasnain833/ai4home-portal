import prisma from "../lib/prisma.js";
import { triggerAutomation } from "../lib/automation-events.js";
import { findDuplicateLead } from "../lib/lead-dedup.js";
import { maybeAlertOnSyncFailure } from "../lib/sync-alerts.js";
import {
  getAuthenticatedClient,
  mapSalesforceRecordToLead,
  DEFAULT_FIELD_MAPPINGS,
  filterQueryableFields,
} from "./salesforce-service.js";

export async function runIncrementalSync(companyId) {
  const auth = await getAuthenticatedClient(companyId);
  if (!auth) {
    const connection = await prisma.salesforceConnection.findUnique({
      where: { companyId },
      select: { isActive: true },
    });

    if (connection?.isActive) {
      const message =
        "Salesforce authentication failed — the access token could not be refreshed. The connection likely needs to be reauthorized.";
      await prisma.syncLog.create({
        data: {
          companyId,
          direction: "INBOUND",
          action: "INCREMENTAL_SYNC",
          status: "ERROR",
          errorCount: 1,
          message,
          metadata: { errors: [message], reason: "auth-refresh-failed" },
        },
      });
      await maybeAlertOnSyncFailure(companyId, { action: "incremental sync" });
      return { ok: false, reason: "auth-failed", message };
    }

    return {
      ok: false,
      reason: "no-connection",
      message: "No active Salesforce connection.",
    };
  }
  const { client, connection } = auth;

  const mappings = await prisma.salesforceFieldMapping.findMany({
    where: { companyId, isActive: true },
  });
  const activeMappings =
    mappings.length > 0
      ? mappings
      : DEFAULT_FIELD_MAPPINGS.map((m) => ({
          ...m,
          isConsentField: m.isConsentField || false,
        }));

  const sfFields = [
    "Id",
    "SystemModstamp",
    ...activeMappings.map((m) => m.salesforceField),
  ];
  const uniqueFields = [...new Set(sfFields)];
  const { fields: queryableFields, skipped } = await filterQueryableFields(client, "Lead", uniqueFields);
  if (skipped.length) {
    console.warn(`[Salesforce Sync] Skipping fields not present on Lead in this org: ${skipped.join(", ")}`);
  }
  const lastSyncIso = connection.lastSyncAt
    ? connection.lastSyncAt.toISOString().replace("Z", "+00:00")
    : null;

  let soql = `SELECT ${queryableFields.join(", ")} FROM Lead`;
  if (lastSyncIso) soql += ` WHERE SystemModstamp > ${lastSyncIso}`;
  soql += " ORDER BY SystemModstamp ASC";

  // Taken before the query: a lead changed while this run works is picked up by the next one.
  const syncStartedAt = new Date(Date.now() - 60_000);
  let firstFailedStamp = null;

  let allRecords = [];
  let result = await client.query(soql);
  allRecords = result.records || [];
  while (!result.done && result.nextRecordsUrl) {
    result = await client.queryMore(result.nextRecordsUrl);
    allRecords.push(...(result.records || []));
  }

  let createdCount = 0;
  let updatedCount = 0;
  let errorCount = 0;
  const errors = [];

  for (const sfRecord of allRecords) {
    try {
      const leadData = mapSalesforceRecordToLead(sfRecord, activeMappings);
      if (!leadData.firstName || !leadData.lastName) {
        errorCount++;
        errors.push(`Missing required fields for record ${sfRecord.Id || "unknown"}`);
        continue;
      }
      const externalId = leadData.externalId;
      delete leadData.externalId;
      // Consent only comes from the homeowner: a sync may turn opt-in off, never back on
      // (an opt-out recorded here, such as a STOP reply, must not be undone by the CRM).
      const keepOptOut = (lead) => {
        const data = { ...leadData };
        if (data.emailOptIn === true && lead.emailOptIn === false) delete data.emailOptIn;
        if (data.smsOptIn === true && lead.smsOptIn === false) delete data.smsOptIn;
        return data;
      };

      const existing = externalId
        ? await prisma.lead.findFirst({ where: { companyId, externalId } })
        : null;

      if (existing) {
        await prisma.lead.update({
          where: { id: existing.id },
          data: {
            ...keepOptOut(existing),
            source: "SALESFORCE",
            archived: false,
            archivedAt: null,
          },
        });
        updatedCount++;
      } else {
        const crossMatch = externalId
          ? await findDuplicateLead(companyId, leadData.email, leadData.phone)
          : null;

        if (crossMatch && !crossMatch.externalId) {
          await prisma.lead.update({
            where: { id: crossMatch.id },
            data: {
              ...keepOptOut(crossMatch),
              source: "SALESFORCE",
              externalId,
              archived: false,
              archivedAt: null,
            },
          });
          updatedCount++;
          continue;
        }

        const created = await prisma.lead.create({
          data: {
            companyId,
            source: "SALESFORCE",
            externalId: externalId || null,
            firstName: leadData.firstName,
            lastName: leadData.lastName,
            email: leadData.email || null,
            phone: leadData.phone || null,
            street: leadData.street || null,
            city: leadData.city || null,
            state: leadData.state || null,
            zipCode: leadData.zipCode || null,
            status: "New",
            emailOptIn: leadData.emailOptIn ?? false,
            smsOptIn: leadData.smsOptIn ?? false,
            consentSource:
              leadData.emailOptIn || leadData.smsOptIn
                ? "Salesforce Sync"
                : "Salesforce (consent unknown)",
            consentTimestamp:
              leadData.emailOptIn || leadData.smsOptIn ? new Date() : null,
            customFields: leadData.customFields || null,
          },
        });
        createdCount++;
        await triggerAutomation({
          companyId,
          leadId: created.id,
          event: "CRM_INGEST",
          context: { source: "SALESFORCE" },
        });
      }
    } catch (recordError) {
      errorCount++;
      errors.push(recordError.message || "Unknown error");
      // A failed write (not bad data) is retried next run: the watermark stays before it.
      if (!firstFailedStamp && sfRecord.SystemModstamp) firstFailedStamp = new Date(sfRecord.SystemModstamp);
    }
  }

  let archivedCount = 0;
  try {
    if (lastSyncIso) {
      const delSoql = `SELECT Id FROM Lead WHERE IsDeleted = true AND SystemModstamp > ${lastSyncIso}`;
      let dr = await client.queryAll(delSoql);
      const delRecords = dr.records || [];
      while (!dr.done && dr.nextRecordsUrl) {
        dr = await client.queryMore(dr.nextRecordsUrl);
        delRecords.push(...(dr.records || []));
      }
      const deletedIds = delRecords.map((r) => r.Id).filter(Boolean);
      if (deletedIds.length) {
        const updated = await prisma.lead.updateMany({
          where: { companyId, externalId: { in: deletedIds }, archived: false },
          data: { archived: true, archivedAt: new Date() },
        });
        archivedCount = updated.count;
      }
    }
  } catch (delErr) {
    errors.push(`Delete reconcile failed: ${delErr.message || delErr}`);
  }

  const changed = createdCount + updatedCount + archivedCount;
  const syncStatus =
    errorCount > 0 && changed > 0 ? "WARNING" : errorCount > 0 ? "ERROR" : "SUCCESS";
  const message = `Incremental sync complete. Created: ${createdCount}, Updated: ${updatedCount}, Archived: ${archivedCount}, Errors: ${errorCount}`;

  await prisma.salesforceConnection.update({
    where: { companyId },
    data: {
      lastSyncAt: firstFailedStamp ? new Date(Math.min(firstFailedStamp.getTime() - 1, syncStartedAt.getTime())) : syncStartedAt,
      lastSyncStatus: syncStatus,
      lastSyncMessage: message,
    },
  });

  await prisma.syncLog.create({
    data: {
      companyId,
      direction: "INBOUND",
      action: "INCREMENTAL_SYNC",
      status: syncStatus,
      recordCount: createdCount + updatedCount,
      errorCount,
      message,
      metadata: errors.length > 0 ? { errors: errors.slice(0, 50) } : undefined,
    },
  });

  if (syncStatus === "ERROR") {
    await maybeAlertOnSyncFailure(companyId, { action: "incremental sync" });
  }

  return {
    ok: true,
    totalProcessed: allRecords.length,
    createdCount,
    updatedCount,
    archivedCount,
    errorCount,
    status: syncStatus,
    message,
  };
}
