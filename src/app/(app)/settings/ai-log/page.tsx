export const dynamic = 'force-dynamic';

import { requirePageSession } from '@/lib/auth';
import {
  getSystemPrompt,
  listAiCalls,
  resolvePromptRef,
  summarizeAiCalls,
  type AiCallRow,
  type PromptSource,
} from '@/db/queries/ai-calls';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { getDict, getLocale } from '@/i18n/request';
import type { Dictionary } from '@/i18n/en';
import { AI_FEATURES, AI_PROVIDERS, type AiFeature, type AiProvider } from '@/lib/ai-log/features';
import { expandsToSent } from '@/lib/ai-log/hash';
import { splitPrompt } from '@/lib/ai-log/placeholders';
import { SCRIBE_MONTHLY_CREDITS } from '@/lib/ai-log/pricing';
import { currentMonthInAppTZ, formatISODay, formatInAppTZ, isISOMonth, shiftMonthISO } from '@/lib/date';
import { cn } from '@/lib/utils';
import { ArrowLeftIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';

const LIMIT = 50;

type SearchParams = Promise<{ month?: string; feature?: string; provider?: string; page?: string }>;

function isFeature(value: string | undefined): value is AiFeature {
  return (AI_FEATURES as readonly string[]).includes(value ?? '');
}

function isProvider(value: string | undefined): value is AiProvider {
  return (AI_PROVIDERS as readonly string[]).includes(value ?? '');
}

/** The reply as stored, pretty-printed when it is a JSON object (Claude's
 *  structured answer); a transcript or anything else is shown as it is. */
function prettyReply(text: string): string {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed !== null && typeof parsed === 'object' ? JSON.stringify(parsed, null, 2) : text;
  } catch {
    return text;
  }
}

/** The formatters for one request's language. Numbers only: the words around
 *  them are in the dictionary. */
function formatters(locale: string) {
  const usd = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
  const credits = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const integer = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const seconds = new Intl.NumberFormat(locale, { style: 'unit', unit: 'second', maximumFractionDigits: 1 });
  const kilobytes = new Intl.NumberFormat(locale, { style: 'unit', unit: 'kilobyte', maximumFractionDigits: 0 });
  return {
    usd: (n: number) => usd.format(n),
    credits: (n: number) => credits.format(n),
    integer: (n: number) => integer.format(n),
    seconds: (ms: number) => seconds.format(ms / 1000),
    kilobytes: (bytes: number) => kilobytes.format(bytes / 1000),
  };
}
type Formatters = ReturnType<typeof formatters>;

export default async function AiLogPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePageSession();
  const params = await searchParams;
  const d = await getDict();
  const fmt = formatters(await getLocale());
  const t = d.aiLog;

  // Every param is hand-editable; one that names nothing is ignored.
  const currentMonth = currentMonthInAppTZ();
  const month = isISOMonth(params.month) ? params.month : currentMonth;
  const feature = isFeature(params.feature) ? params.feature : undefined;
  const provider = isProvider(params.provider) ? params.provider : undefined;
  const requestedPage = Math.max(1, parseInt(params.page ?? '1', 10) || 1);

  const filter = { month, feature, provider };
  const summary = summarizeAiCalls(filter);
  const { items, total, page } = listAiCalls({ ...filter, page: requestedPage, limit: LIMIT });
  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  // One lookup per distinct token or system prompt on the page.
  const refs = new Map<string, ReturnType<typeof resolvePromptRef>>();
  const resolve = (token: string) => {
    if (!refs.has(token)) refs.set(token, resolvePromptRef(token));
    return refs.get(token)!;
  };
  // Each distinct system prompt is rendered once, below the list; a row links
  // to it. Map order is first use, so the list's order.
  const systems = new Map<string, string | null>();
  for (const row of items) {
    if (row.system_hash && !systems.has(row.system_hash)) {
      systems.set(row.system_hash, getSystemPrompt(row.system_hash));
    }
  }

  function buildHref(overrides: { month?: string; page?: number }) {
    const p = new URLSearchParams();
    const nm = overrides.month ?? month;
    const np = overrides.page ?? page;
    if (nm !== currentMonth) p.set('month', nm);
    if (feature) p.set('feature', feature);
    if (provider) p.set('provider', provider);
    if (np > 1) p.set('page', String(np));
    const qs = p.toString();
    return `/settings/ai-log${qs ? `?${qs}` : ''}` as Route;
  }

  const sourceLabel = (source: PromptSource) =>
    source.kind === 'entry'
      ? t.sourceEntry(formatISODay(source.day, d.dates.dayShortWithYear, d.dates.locale), source.version)
      : source.kind === 'profile'
        ? t.sourceProfile(source.version)
        : t.sourceNote(
            d.profile.aiNotes.kinds[source.noteKind],
            formatInAppTZ(source.at, d.dates.dayShortWithYear, d.dates.locale),
          );

  const prevMonth = shiftMonthISO(month, -1);
  const nextMonth = shiftMonthISO(month, 1);
  const monthNav = 'flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground';
  const selectClass =
    'h-8 rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-1 focus:ring-ring';

  return (
    <div className='space-y-6'>
      <div className='flex items-center gap-2'>
        <Link
          href='/settings'
          className='inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground'
        >
          <ArrowLeftIcon className='size-3' />
          {d.common.backToSettings}
        </Link>
        <h1 className='text-xl font-semibold tracking-tight'>{t.title}</h1>
      </div>

      <div className='flex items-center justify-between'>
        <Link href={buildHref({ month: prevMonth, page: 1 })} aria-label={d.calendar.previousMonth} className={monthNav}>
          <ChevronLeftIcon className='size-4' />
        </Link>
        <h2 className='text-base font-medium'>
          {formatISODay(month + '-01', d.dates.monthYear, d.dates.locale)}
        </h2>
        {/* No calls can lie in a month that has not begun. */}
        {nextMonth <= currentMonth ? (
          <Link href={buildHref({ month: nextMonth, page: 1 })} aria-label={d.calendar.nextMonth} className={monthNav}>
            <ChevronRightIcon className='size-4' />
          </Link>
        ) : (
          <span className='size-8' />
        )}
      </div>

      <form method='get' className='flex flex-wrap gap-2'>
        {month !== currentMonth && <input type='hidden' name='month' value={month} />}
        <select name='feature' defaultValue={feature ?? ''} className={cn(selectClass, 'flex-1')}>
          <option value=''>{t.allFeatures}</option>
          {AI_FEATURES.map((f) => (
            <option key={f} value={f}>
              {t.features[f]}
            </option>
          ))}
        </select>
        <select name='provider' defaultValue={provider ?? ''} className={selectClass}>
          <option value=''>{t.allProviders}</option>
          {AI_PROVIDERS.map((p) => (
            <option key={p} value={p}>
              {t.providers[p]}
            </option>
          ))}
        </select>
        <button type='submit' className={buttonVariants()}>
          {t.filterButton}
        </button>
      </form>

      {summary.length > 0 && (
        <Card size='sm'>
          <CardContent className='space-y-1'>
            {summary.map((s) => (
              <p key={s.provider} className='flex flex-wrap gap-x-2 text-sm'>
                <span className='font-medium'>{t.providers[s.provider]}</span>
                <span className='text-muted-foreground'>{t.summary.calls(s.calls)}</span>
                <span className='tabular-nums'>{fmt.usd(s.costUsd)}</span>
                {/* The monthly quota is for the whole month; under a feature
                    filter the credits are only part of it, so they stand alone. */}
                {s.provider === 'elevenlabs' && (
                  <span className='tabular-nums'>
                    {feature
                      ? t.rowCredits(fmt.credits(s.credits))
                      : t.summary.credits(fmt.credits(s.credits), fmt.integer(SCRIBE_MONTHLY_CREDITS))}
                  </span>
                )}
                {s.unknownCost > 0 && (
                  <span className='text-muted-foreground'>{t.summary.unknownCost(s.unknownCost)}</span>
                )}
              </p>
            ))}
          </CardContent>
        </Card>
      )}

      <p className='text-xs text-muted-foreground'>{t.resultCount(total)}</p>

      <div className='divide-y divide-border rounded-md border'>
        {items.length === 0 ? (
          <p className='p-4 text-sm text-muted-foreground'>{d.common.noResults}</p>
        ) : (
          items.map((row) => (
            <CallRow
              key={row.id}
              row={row}
              d={d}
              fmt={fmt}
              systemHash={row.system_hash && systems.get(row.system_hash) != null ? row.system_hash : null}
              userMessage={
                row.user_text === null ? null : (
                  <UserMessage row={row} resolve={resolve} label={sourceLabel} drift={t.expansionDrift} />
                )
              }
            />
          ))
        )}
      </div>

      {totalPages > 1 && (
        <div className='flex items-center justify-between'>
          {page > 1 ? (
            <Link href={buildHref({ page: page - 1 })} className='text-sm text-muted-foreground hover:text-foreground'>
              {d.common.previous}
            </Link>
          ) : (
            <span />
          )}
          <span className='text-xs text-muted-foreground'>{t.pageIndicator(page, totalPages)}</span>
          {page < totalPages ? (
            <Link href={buildHref({ page: page + 1 })} className='text-sm text-muted-foreground hover:text-foreground'>
              {d.common.next}
            </Link>
          ) : (
            <span />
          )}
        </div>
      )}

      {systems.size > 0 && (
        <section className='space-y-2'>
          <h2 className='text-sm font-medium'>{t.systemPrompts}</h2>
          {[...systems].map(([hash, text]) =>
            text === null ? null : (
              <details key={hash} id={systemAnchor(hash)} className='scroll-mt-4 text-xs'>
                <summary className='cursor-pointer font-mono text-muted-foreground hover:text-foreground'>
                  {shortHash(hash)}
                </summary>
                <pre className={cn(preClass, 'mt-1')}>{text}</pre>
              </details>
            ),
          )}
        </section>
      )}
    </div>
  );
}

/** A system prompt's in-page anchor and its label: the start of its sha256. */
function systemAnchor(hash: string): string {
  return `system-${hash}`;
}

function shortHash(hash: string): string {
  return hash.slice(0, 12);
}

function rowCost(row: AiCallRow, d: Dictionary, fmt: Formatters): string {
  if (row.cost_usd === null) return d.aiLog.unknownCost;
  const usd = fmt.usd(row.cost_usd);
  return row.credits === null ? usd : `${usd} · ${d.aiLog.rowCredits(fmt.credits(row.credits))}`;
}

function CallRow({
  row,
  d,
  fmt,
  systemHash,
  userMessage,
}: {
  row: AiCallRow;
  d: Dictionary;
  fmt: Formatters;
  systemHash: string | null;
  userMessage: ReactNode;
}) {
  const t = d.aiLog;
  const usage: [string, string][] = [];
  if (row.input_tokens !== null) usage.push([t.inputTokens, fmt.integer(row.input_tokens)]);
  if (row.output_tokens !== null) {
    const thinking = row.thinking_tokens ? ` (${t.thinkingTokens} ${fmt.integer(row.thinking_tokens)})` : '';
    usage.push([t.outputTokens, fmt.integer(row.output_tokens) + thinking]);
  }
  if (row.cache_read_tokens !== null) usage.push([t.cacheReadTokens, fmt.integer(row.cache_read_tokens)]);
  if (row.cache_write_tokens !== null) usage.push([t.cacheWriteTokens, fmt.integer(row.cache_write_tokens)]);
  if (row.stop_reason !== null) usage.push([t.stopReason, row.stop_reason]);
  if (row.audio_ms !== null) usage.push([t.audioLength, fmt.seconds(row.audio_ms)]);
  if (row.audio_bytes !== null) usage.push([t.audioSize, fmt.kilobytes(row.audio_bytes)]);

  return (
    <div className='space-y-1 p-3'>
      <div className='flex flex-wrap items-center gap-x-3 gap-y-1 text-xs'>
        <span className='tabular-nums text-muted-foreground'>
          {formatInAppTZ(row.started_at, d.dates.timestampWithSeconds, d.dates.locale)}
        </span>
        <span className='font-medium'>{t.features[row.feature]}</span>
        <code className='rounded bg-muted px-1.5 py-0.5 font-mono'>{row.model}</code>
        <span className='tabular-nums text-muted-foreground'>{fmt.seconds(row.duration_ms)}</span>
        <span className='tabular-nums'>{rowCost(row, d, fmt)}</span>
        {row.outcome === 'ok' ? (
          <Badge variant='secondary'>{t.ok}</Badge>
        ) : (
          <Badge variant='destructive'>{row.outcome}</Badge>
        )}
      </div>
      <details className='text-xs'>
        <summary className='cursor-pointer text-muted-foreground hover:text-foreground'>{t.details}</summary>
        <div className='mt-2 space-y-3'>
          {systemHash !== null && (
            <Section title={t.systemPrompt}>
              <a href={`#${systemAnchor(systemHash)}`} className='font-mono text-muted-foreground underline underline-offset-2 hover:text-foreground'>
                {shortHash(systemHash)}
              </a>
            </Section>
          )}
          {userMessage !== null && <Section title={t.userMessage}>{userMessage}</Section>}
          {row.response_text !== null && (
            <Section title={t.response}>
              <pre className={preClass}>{prettyReply(row.response_text)}</pre>
            </Section>
          )}
          {usage.length > 0 && (
            <Section title={t.usage}>
              <dl className='grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5'>
                {usage.map(([label, value]) => (
                  <div key={label} className='contents'>
                    <dt className='text-muted-foreground'>{label}</dt>
                    <dd className='tabular-nums'>{value}</dd>
                  </div>
                ))}
              </dl>
            </Section>
          )}
          {row.meta !== null && (
            <Section title={t.meta}>
              <pre className={preClass}>{prettyReply(row.meta)}</pre>
            </Section>
          )}
        </div>
      </details>
    </div>
  );
}

const preClass = 'overflow-x-auto whitespace-pre-wrap break-words rounded bg-muted p-2 font-mono text-xs';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className='space-y-1'>
      <h3 className='font-medium'>{title}</h3>
      {children}
    </section>
  );
}

/**
 * The user message as it was sent. A row stored with placeholders is expanded
 * here, each passage that came from a stored row marked with its source; a
 * passage can sit inside a quoted draft, and is labelled by its token anyway.
 * A row stored raw is shown exactly as stored, `⟦` included. If the expansion
 * no longer matches the hash of what was sent, a notice says so above it.
 */
function UserMessage({
  row,
  resolve,
  label,
  drift,
}: {
  row: AiCallRow;
  resolve: (token: string) => ReturnType<typeof resolvePromptRef>;
  label: (source: PromptSource) => string;
  drift: string;
}) {
  const text = row.user_text ?? '';
  if (!row.placeholders) return <pre className={preClass}>{text}</pre>;
  const intact =
    row.user_text_sha256 === null || expandsToSent(text, row.user_text_sha256, (token) => resolve(token)?.text ?? null);
  return (
    <>
      {!intact && <p className='text-sm text-destructive'>{drift}</p>}
      <pre className={preClass}>
        {splitPrompt(text).map((segment, i) => {
          if ('text' in segment) return segment.text;
          const ref = resolve(segment.token);
          // A reference that no longer resolves shows its token, as expandPrompt does.
          if (!ref) return segment.token;
          return (
            <mark key={i} className='rounded-sm bg-primary/10 text-foreground ring-1 ring-primary/30'>
              <Badge variant='outline' className='mr-1 select-none bg-background font-sans'>
                {label(ref.source)}
              </Badge>
              {ref.text}
            </mark>
          );
        })}
      </pre>
    </>
  );
}
