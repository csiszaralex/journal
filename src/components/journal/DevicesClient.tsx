"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { BellIcon, BellOffIcon, ClockIcon, LoaderIcon, SmartphoneIcon, TrashIcon, SendIcon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import {
  updateSubscriptionAction,
  deleteSubscriptionAction,
  sendTestNotificationAction,
  sendScheduledPreviewAction,
  toggleSubscriptionAction,
  type SendActionResult,
} from "@/actions/subscriptions";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useI18n } from "@/i18n/provider";
import { attemptAction } from "@/lib/action-result";
import { formatClockTime, parseClockTime } from "@/lib/clock-time";
import { DEVICE_LABEL_MAX_LENGTH } from "@/lib/validation";
import type { SendKind } from "@/i18n/en/devices";

type Subscription = {
  id: string;
  endpoint: string;
  device_label: string;
  timezone: string;
  notify_hour: number;
  notify_minute: number;
  notify_hour_weekend: number;
  notify_minute_weekend: number;
  enabled: number;
  created_at: number;
};

const ALL_TIMEZONES = (() => {
  // Chrome leaves "UTC" out of the list it reports.
  const zones = new Set([...Intl.supportedValuesOf("timeZone"), "UTC"]);
  return [...zones].sort();
})();

/** Every zone the browser knows, plus the card's own zone if the list lacks it. */
function timezoneOptions(current: string): string[] {
  return ALL_TIMEZONES.includes(current) ? ALL_TIMEZONES : [...ALL_TIMEZONES, current].sort();
}

export function DevicesClient({ subscriptions: initial, vapidPublicKey }: { subscriptions: Subscription[]; vapidPublicKey: string }) {
  const d = useI18n();
  const [subscriptions, setSubscriptions] = useState(initial);
  const [subscribing, setSubscribing] = useState(false);
  const [isPending, startTransition] = useTransition();
  // Removing asks first; the other buttons act at once, as each is undone by
  // pressing it again (or picking the old value).
  const [removeTarget, setRemoveTarget] = useState<Subscription | null>(null);
  // The push endpoint this browser is subscribed with, which is how its own
  // card is found among the others. Null when it is not subscribed.
  const [ownEndpoint, setOwnEndpoint] = useState<string | null>(null);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let cancelled = false;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => {
        if (!cancelled) setOwnEndpoint(sub?.endpoint ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // This device first, the rest in the server's order.
  const ordered = useMemo(
    () => [...subscriptions].sort((a, b) => Number(b.endpoint === ownEndpoint) - Number(a.endpoint === ownEndpoint)),
    [subscriptions, ownEndpoint]
  );

  /** Runs a card's action and says so when it fails; true on success. */
  async function run(call: Parameters<typeof attemptAction>[0]): Promise<boolean> {
    const failure = await attemptAction(call, d.common);
    if (failure) toast.error(failure);
    return failure === null;
  }

  function confirmRemove() {
    const target = removeTarget;
    if (!target) return;
    startTransition(async () => {
      if (!(await run(() => deleteSubscriptionAction({ id: target.id })))) return;
      setSubscriptions((prev) => prev.filter((s) => s.id !== target.id));
      setRemoveTarget(null);
    });
  }

  // `kind` names which button was pressed, not the words to print: the
  // dictionary writes each of these messages out in full, per language.
  function reportResult(kind: SendKind, data: SendActionResult | undefined, serverError: string | undefined) {
    const send = d.devices.send;
    if (serverError) {
      toast.error(send.failed(kind, serverError));
      return;
    }
    if (!data) {
      toast.error(send.noResponse(kind));
      return;
    }
    if (data.ok) {
      toast.success(send.sent(kind));
      return;
    }
    if (data.reason === "gone") {
      toast.error(send.expired);
      return;
    }
    if (data.reason === "not-found") {
      toast.error(send.notFound);
      return;
    }
    if (data.statusCode) {
      toast.error(
        data.message
          ? send.failedWithStatus(kind, data.statusCode, data.message)
          : send.failedUnknownWithStatus(kind, data.statusCode)
      );
      return;
    }
    toast.error(data.message ? send.failed(kind, data.message) : send.failedUnknown(kind));
  }

  async function handleSubscribe() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      toast.error(d.devices.subscribe.notSupported);
      return;
    }
    setSubscribing(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast.error(d.devices.subscribe.permissionDenied);
        return;
      }

      // Wait for SW with a timeout — fails gracefully if SW isn't registered.
      // The message is translated here because the catch below shows it.
      const swReady = Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(d.devices.subscribe.serviceWorkerTimeout)), 8000)
        ),
      ]);
      const reg = await swReady;
      const existing = await reg.pushManager.getSubscription();
      if (existing) await existing.unsubscribe();

      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: vapidPublicKey,
      });

      const json = sub.toJSON();
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: json.keys,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      if (res.ok) {
        window.location.reload();
        return;
      }
      // Without this the button just goes quiet on any refusal — a throttled
      // request answers 429 rather than throwing, so the catch below never sees it.
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      toast.error(body?.error ?? d.devices.subscribe.failedWithStatus(res.status));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : d.devices.subscribe.failed);
    } finally {
      setSubscribing(false);
    }
  }

  async function handleUnsubscribeThis() {
    if (!("serviceWorker" in navigator)) return;
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await fetch("/api/push/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: sub.endpoint }),
      });
      await sub.unsubscribe();
      window.location.reload();
    }
  }

  return (
    <div className="space-y-6">
      {/* Subscribe this device */}
      <div className="flex flex-wrap gap-3">
        <Button onClick={handleSubscribe} disabled={subscribing} size="sm" className="gap-2">
          {subscribing ? <LoaderIcon className="size-4 animate-spin" /> : <BellIcon className="size-4" />}
          {d.devices.enableOnThisDevice}
        </Button>
        <Button onClick={handleUnsubscribeThis} variant="ghost" size="sm" className="gap-2 text-muted-foreground">
          <BellOffIcon className="size-4" />
          {d.devices.disableThisDevice}
        </Button>
      </div>

      {subscriptions.length === 0 ? (
        <p className="text-sm text-muted-foreground/60 py-4">{d.devices.empty}</p>
      ) : (
        <div className="space-y-4">
          {ordered.map((sub) => (
            <SubscriptionCard
              key={sub.id}
              sub={sub}
              isOwn={sub.endpoint === ownEndpoint}
              isPending={isPending}
              onUpdate={(patch) =>
                startTransition(async () => {
                  if (!(await run(() => updateSubscriptionAction({ id: sub.id, patch })))) return;
                  setSubscriptions((prev) =>
                    prev.map((s) => (s.id === sub.id ? { ...s, ...patch } : s))
                  );
                })
              }
              onDelete={() => setRemoveTarget(sub)}
              onTest={() =>
                startTransition(async () => {
                  const result = await sendTestNotificationAction({ id: sub.id });
                  reportResult("test", result?.data, result?.serverError);
                })
              }
              onPreview={() =>
                startTransition(async () => {
                  const result = await sendScheduledPreviewAction({ id: sub.id });
                  reportResult("preview", result?.data, result?.serverError);
                })
              }
              onToggle={(enabled) =>
                startTransition(async () => {
                  if (!(await run(() => toggleSubscriptionAction({ id: sub.id, enabled })))) return;
                  setSubscriptions((prev) =>
                    prev.map((s) => (s.id === sub.id ? { ...s, enabled: enabled ? 1 : 0 } : s))
                  );
                })
              }
            />
          ))}
        </div>
      )}

      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
        title={d.devices.card.removeConfirm.title}
        description={d.devices.card.removeConfirm.description(removeTarget?.device_label ?? "")}
        confirmLabel={d.devices.card.removeConfirm.action}
        onConfirm={confirmRemove}
        pending={isPending}
        pendingLabel={d.common.deleting}
      />
    </div>
  );
}

function SubscriptionCard({
  sub,
  isOwn,
  isPending,
  onUpdate,
  onDelete,
  onTest,
  onPreview,
  onToggle,
}: {
  sub: Subscription;
  /** Whether this browser is the device on the card. */
  isOwn: boolean;
  isPending: boolean;
  onUpdate: (patch: Partial<Subscription>) => void;
  onDelete: () => void;
  onTest: () => void;
  onPreview: () => void;
  onToggle: (enabled: boolean) => void;
}) {
  const d = useI18n();
  const [label, setLabel] = useState(sub.device_label);
  const [timezone, setTimezone] = useState(sub.timezone);
  const timezones = useMemo(() => timezoneOptions(sub.timezone), [sub.timezone]);
  const [hour, setHour] = useState(sub.notify_hour);
  const [minute, setMinute] = useState(sub.notify_minute);
  const [weekendHour, setWeekendHour] = useState(sub.notify_hour_weekend);
  const [weekendMinute, setWeekendMinute] = useState(sub.notify_minute_weekend);

  return (
    <div className="rounded-xl border border-border bg-card p-4 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <SmartphoneIcon className="size-4 text-muted-foreground shrink-0" />
          <Input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onBlur={() => label !== sub.device_label && onUpdate({ device_label: label })}
            maxLength={DEVICE_LABEL_MAX_LENGTH}
            className="h-7 text-sm font-medium border-transparent bg-transparent px-1 focus:border-input focus:bg-background"
          />
          {isOwn && <Badge variant="secondary">{d.devices.card.thisDevice}</Badge>}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={onTest}
            disabled={isPending}
            title={d.devices.card.sendTest}
            aria-label={d.devices.card.sendTest}
          >
            <SendIcon className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={onPreview}
            disabled={isPending}
            title={d.devices.card.sendPreview}
            aria-label={d.devices.card.sendPreview}
          >
            <SparklesIcon className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => onToggle(!sub.enabled)}
            disabled={isPending}
            title={d.devices.card.toggle(Boolean(sub.enabled))}
            aria-label={d.devices.card.toggle(Boolean(sub.enabled))}
          >
            {sub.enabled ? <BellIcon className="size-3.5" /> : <BellOffIcon className="size-3.5 text-muted-foreground" />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-destructive hover:text-destructive"
            onClick={onDelete}
            disabled={isPending}
            title={d.devices.card.remove}
            aria-label={d.devices.card.remove}
          >
            <TrashIcon className="size-3.5" />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1">
          <Label className="text-xs text-muted-foreground">{d.devices.card.timezoneLabel}</Label>
          <Combobox
            items={timezones}
            value={timezone}
            onValueChange={(v) => {
              if (!v) return;
              setTimezone(v);
              onUpdate({ timezone: v });
            }}
          >
            <ComboboxInput
              placeholder={d.devices.card.timezoneSearchPlaceholder}
              className="h-7 text-xs [&_input]:h-full [&_input]:text-xs md:[&_input]:text-xs"
              // The field shows the current zone; selecting it on focus lets the
              // first keystroke start a search instead of editing that name.
              onFocus={(e) => e.currentTarget.select()}
            />
            <ComboboxContent>
              <ComboboxEmpty>{d.devices.card.timezoneEmpty}</ComboboxEmpty>
              <ComboboxList>
                {(tz: string) => (
                  <ComboboxItem key={tz} value={tz}>{tz}</ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
        </div>
        <TimeField
          label={d.devices.card.notifyWeekdayTimeLabel}
          hour={hour}
          minute={minute}
          onChange={(h, m) => {
            setHour(h);
            setMinute(m);
            onUpdate({ notify_hour: h, notify_minute: m });
          }}
        />
        <TimeField
          label={d.devices.card.notifyWeekendTimeLabel}
          hour={weekendHour}
          minute={weekendMinute}
          onChange={(h, m) => {
            setWeekendHour(h);
            setWeekendMinute(m);
            onUpdate({ notify_hour_weekend: h, notify_minute_weekend: m });
          }}
        />
      </div>

      <p className="text-[10px] text-muted-foreground/50 truncate" title={sub.endpoint}>
        {sub.endpoint.slice(0, 60)}…
      </p>
    </div>
  );
}

/**
 * A labelled 24-hour "HH:MM" text field (the native time input follows the
 * OS locale, so it can show AM/PM). Any minute is allowed: the server accepts
 * 0..59 and the worker checks every minute. The text is read on blur or Enter:
 * a valid time is shown zero-padded and saved if it changed, anything else
 * goes back to the last saved time.
 */
function TimeField({
  label,
  hour,
  minute,
  onChange,
}: {
  label: string;
  hour: number;
  minute: number;
  onChange: (hour: number, minute: number) => void;
}) {
  const saved = formatClockTime(hour, minute);
  const [draft, setDraft] = useState(saved);

  function commit() {
    const parsed = parseClockTime(draft);
    if (!parsed) {
      setDraft(saved);
      return;
    }
    const text = formatClockTime(parsed.hour, parsed.minute);
    setDraft(text);
    if (text !== saved) onChange(parsed.hour, parsed.minute);
  }

  return (
    <div className="flex flex-col gap-1">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <InputGroup className="h-7">
        <InputGroupInput
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
          }}
          placeholder="21:00"
          inputMode="numeric"
          maxLength={5}
          aria-label={label}
          className="h-full text-xs md:text-xs"
        />
        <InputGroupAddon align="inline-end">
          <ClockIcon />
        </InputGroupAddon>
      </InputGroup>
    </div>
  );
}
