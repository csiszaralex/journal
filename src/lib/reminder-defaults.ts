// The reminder time a device gets until its owner picks one, on weekdays and
// at the weekend alike. Free of imports because src/db/schema.ts takes its
// column defaults from here, and upsertSubscription in
// src/db/queries/subscriptions.ts fills a new row with the same values.

export const DEFAULT_NOTIFY_HOUR = 21;
export const DEFAULT_NOTIFY_MINUTE = 0;
