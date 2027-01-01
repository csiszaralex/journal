export const dynamic = 'force-dynamic';

import { RecordingItem, type RecordingView } from '@/components/settings/RecordingItem';
import { listRecordings } from '@/db/queries/recordings';
import { getDict } from '@/i18n/request';
import { requirePageSession } from '@/lib/auth';
import { formatISODay } from '@/lib/date';
import { RECORDING_RETENTION_DAYS } from '@/lib/recordings/config';
import { AUDIO_DIR, audioExists } from '@/lib/recordings/store';

export default async function RecordingsPage() {
  await requirePageSession();
  const d = await getDict();

  // listRecordings is newest first, so each day keeps that order inside it.
  const byDay = new Map<string, RecordingView[]>();
  for (const r of listRecordings()) {
    const day = byDay.get(r.journal_date) ?? [];
    day.push({
      id: r.id,
      field: r.field,
      source: r.source,
      audioMs: r.audio_ms,
      transcript: r.transcript,
      retranscript: r.retranscript,
      hasAudio: audioExists(AUDIO_DIR, r.id, r.ext),
    });
    byDay.set(r.journal_date, day);
  }
  // yyyy-MM-dd sorts as text, newest day first.
  const days = [...byDay.entries()].sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0));

  return (
    <div className='space-y-6'>
      <div className='space-y-1'>
        <h1 className='text-xl font-semibold tracking-tight'>{d.recordings.title}</h1>
        <p className='text-sm text-muted-foreground'>{d.recordings.retention(RECORDING_RETENTION_DAYS)}</p>
      </div>

      {days.length === 0 ? (
        <p className='text-sm text-muted-foreground'>{d.recordings.empty}</p>
      ) : (
        days.map(([day, items]) => (
          <section key={day} className='space-y-2'>
            <h2 className='text-sm font-medium'>{formatISODay(day, d.dates.dayLongWithYear, d.dates.locale)}</h2>
            {items.map((rec) => (
              <RecordingItem key={rec.id} recording={rec} />
            ))}
          </section>
        ))
      )}
    </div>
  );
}
