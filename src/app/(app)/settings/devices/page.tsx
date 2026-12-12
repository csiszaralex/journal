export const dynamic = "force-dynamic";

import { requirePageSession } from "@/lib/auth";
import { listSubscriptions } from "@/db/queries/subscriptions";
import { DevicesClient } from "@/components/journal/DevicesClient";
import { env } from "@/env";
import { getDict } from "@/i18n/request";

export default async function DevicesPage() {
  await requirePageSession();
  const d = await getDict();
  // Only what the page shows: the push keys (p256dh, auth) stay on the server.
  const subscriptions = listSubscriptions().map((s) => ({
    id: s.id,
    endpoint: s.endpoint,
    device_label: s.device_label,
    timezone: s.timezone,
    notify_hour: s.notify_hour,
    notify_minute: s.notify_minute,
    notify_hour_weekend: s.notify_hour_weekend,
    notify_minute_weekend: s.notify_minute_weekend,
    enabled: s.enabled,
    created_at: s.created_at,
  }));
  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">{d.devices.title}</h1>
      <DevicesClient subscriptions={subscriptions} vapidPublicKey={env.VAPID_PUBLIC_KEY} />
    </>
  );
}
