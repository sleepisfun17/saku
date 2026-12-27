/**
 * Transactions imported from Actual keep its plain IDs (UUIDs). Receipts sent through the bridge use namespaced IDs
 * such as `pantry-pulse:receipt:42`, so a colon tells the two apart.
 */
export function isActualExternalId(externalId: string | null): externalId is string {
  return externalId !== null && !externalId.includes(":");
}
