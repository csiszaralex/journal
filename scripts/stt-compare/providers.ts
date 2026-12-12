// The speech-to-text services under comparison, each called the way its
// documentation describes, with the key from the environment. Hungarian is
// named up front where the service takes a language; the samples are
// Hungarian, so naming it only removes a guess.

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { basename, extname, join, parse } from 'node:path';

export type ProviderId = 'elevenlabs' | 'elevenlabs-chunked' | 'elevenlabs-v3' | 'speechmatics' | 'openai';

export const PROVIDERS: ProviderId[] = ['elevenlabs', 'elevenlabs-chunked', 'elevenlabs-v3', 'speechmatics', 'openai'];

const MIME: Record<string, string> = {
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.webm': 'audio/webm',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
};

export const AUDIO_EXTENSIONS = Object.keys(MIME);

function audioPart(path: string): Blob {
  const type = MIME[extname(path).toLowerCase()];
  if (!type) throw new Error(`Unsupported audio type: ${path}`);
  return new Blob([readFileSync(path)], { type });
}

function key(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set (expected in .env.local)`);
  return value;
}

async function failed(res: Response, provider: ProviderId): Promise<Error> {
  // The body says why; it never contains the key.
  return new Error(`${provider}: HTTP ${res.status} ${await res.text().catch(() => '')}`);
}

/**
 * ElevenLabs Scribe: POST /v1/speech-to-text, the transcript in `text`.
 * `extra` holds the settings only scribe_v3 takes.
 */
async function scribe(path: string, model: string, extra: [string, string][] = []): Promise<string> {
  const form = new FormData();
  form.append('file', audioPart(path), basename(path));
  form.append('model_id', model);
  form.append('language_code', 'hu');
  form.append('tag_audio_events', 'false');
  for (const [name, value] of extra) form.append(name, value);
  const res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST',
    headers: { 'xi-api-key': key('ELEVENLABS_API_KEY') },
    body: form,
  });
  if (!res.ok) throw await failed(res, 'elevenlabs');
  const body = (await res.json()) as { text?: string };
  return body.text ?? '';
}

/** A pause at least this long may end a chunk… */
const CHUNK_PAUSE_S = 0.7;
/** …once the chunk is at least this long, so a halting sentence is not cut into scraps. */
const CHUNK_MIN_S = 5;
/** What counts as silence, relative to full scale. */
const SILENCE_DB = -35;

/**
 * Where to cut a recording so that its text could appear while Alex is still
 * speaking: the middle of each pause of CHUNK_PAUSE_S or more that falls at
 * least CHUNK_MIN_S after the previous cut. Found with ffmpeg's silencedetect.
 */
function cutPoints(path: string): number[] {
  // silencedetect reports on stderr, which only spawnSync hands back.
  const run = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-nostats', '-i', path, '-af', `silencedetect=noise=${SILENCE_DB}dB:d=${CHUNK_PAUSE_S}`, '-f', 'null', '-'],
    { encoding: 'utf8' },
  );
  if (run.status !== 0) throw new Error(`ffmpeg failed on ${path}: ${run.stderr}`);
  const starts = [...run.stderr.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1]));
  const ends = [...run.stderr.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));

  const cuts: number[] = [];
  let last = 0;
  // A silence still running at the end of the file has no end: nothing to cut.
  ends.forEach((end, i) => {
    const middle = (starts[i] + end) / 2;
    if (middle - last >= CHUNK_MIN_S) {
      cuts.push(middle);
      last = middle;
    }
  });
  return cuts;
}

/**
 * Scribe v2 on the recording cut at its pauses (cutPoints), one request per
 * chunk, the texts joined in order: what the dictation button would show
 * while Alex is still speaking. The chunks are kept in stt-samples/chunks/.
 */
async function scribeChunked(path: string): Promise<string> {
  const dir = join('stt-samples', 'chunks', parse(path).name);
  mkdirSync(dir, { recursive: true });
  const bounds = [0, ...cutPoints(path), Infinity];
  const texts: string[] = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const chunk = join(dir, `${String(i + 1).padStart(2, '0')}.wav`);
    const range = ['-ss', String(bounds[i]), ...(Number.isFinite(bounds[i + 1]) ? ['-to', String(bounds[i + 1])] : [])];
    execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', path, ...range, '-ac', '1', chunk]);
    texts.push((await scribe(chunk, 'scribe_v2')).trim());
  }
  console.log(`${parse(path).name}: ${texts.length} chunks, cut at ${bounds.slice(1, -1).map((s) => s.toFixed(1)).join(', ')} s`);
  return texts.filter(Boolean).join(' ');
}

const SPEECHMATICS = 'https://eu1.asr.api.speechmatics.com/v2';

/**
 * Speechmatics batch: create a job, then ask for its plain-text transcript,
 * which answers 404 until the job is done.
 */
async function speechmatics(path: string): Promise<string> {
  const auth = { Authorization: `Bearer ${key('SPEECHMATICS_API_KEY')}` };
  const form = new FormData();
  form.append('data_file', audioPart(path), basename(path));
  form.append(
    'config',
    JSON.stringify({ type: 'transcription', transcription_config: { language: 'hu', operating_point: 'enhanced' } }),
  );
  const created = await fetch(`${SPEECHMATICS}/jobs`, { method: 'POST', headers: auth, body: form });
  if (!created.ok) throw await failed(created, 'speechmatics');
  const { id } = (await created.json()) as { id: string };

  const deadline = Date.now() + 5 * 60_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 3000));
    const res = await fetch(`${SPEECHMATICS}/jobs/${id}/transcript?format=txt`, { headers: auth });
    if (res.status === 404) continue;
    if (!res.ok) throw await failed(res, 'speechmatics');
    return (await res.text()).trim();
  }
  throw new Error(`speechmatics: job ${id} not done within 5 minutes`);
}

/** OpenAI gpt-transcribe: POST /v1/audio/transcriptions, the transcript in `text`. */
async function openai(path: string): Promise<string> {
  const form = new FormData();
  form.append('file', audioPart(path), basename(path));
  form.append('model', 'gpt-transcribe');
  form.append('language', 'hu');
  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key('OPENAI_API_KEY')}` },
    body: form,
  });
  if (!res.ok) throw await failed(res, 'openai');
  const body = (await res.json()) as { text?: string };
  return body.text ?? '';
}

export const TRANSCRIBE: Record<ProviderId, (path: string) => Promise<string>> = {
  elevenlabs: (path) => scribe(path, 'scribe_v2'),
  'elevenlabs-chunked': scribeChunked,
  // English words come up in Alex's Hungarian ("Claude", "window"); numbers
  // as digits, as he wants them in the journal.
  'elevenlabs-v3': (path) =>
    scribe(path, 'scribe_v3', [
      ['secondary_language_codes', 'en'],
      ['numbers_format', 'digits'],
    ]),
  speechmatics,
  openai,
};
