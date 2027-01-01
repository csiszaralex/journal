export const dynamic = 'force-dynamic';

import { openSync, closeSync, readSync, statSync } from 'node:fs';
import type { NextRequest } from 'next/server';
import { getRecording } from '@/db/queries/recordings';
import { withSession } from '@/lib/api-route';
import { parseRange } from '@/lib/http-range';
import { RECORDING_MIME } from '@/lib/recordings/config';
import { audioExists, audioPath, AUDIO_DIR, isRecordingId } from '@/lib/recordings/store';

/** The headers every answer carries: the audio is private and changes only by
 *  being deleted, so nothing keeps a copy. */
const PRIVATE = { 'Cache-Control': 'private, no-store' };

/** Bytes `start`..`end` (inclusive) of the file at `path`. Files are at most
 *  MAX_UPLOAD_BYTES, so the slice is read whole rather than streamed. */
function readSlice(path: string, start: number, end: number): Uint8Array<ArrayBuffer> {
  const buf = new Uint8Array(end - start + 1);
  const fd = openSync(path, 'r');
  try {
    let read = 0;
    while (read < buf.length) {
      const n = readSync(fd, buf, read, buf.length - read, start + read);
      if (n === 0) break;
      read += n;
    }
  } finally {
    closeSync(fd);
  }
  return buf;
}

/**
 * The audio of recording `id` for the recordings page's player. A 404 (empty,
 * so it reads the same for every cause) for an id that is not a UUID, has no
 * row or whose file is gone. One byte range is served as a 206, so the player
 * can seek; any other Range form gets the whole file.
 */
const serve = (id: string) =>
  withSession(async (req) => {
    const notFound = () => new Response(null, { status: 404, headers: PRIVATE });
    if (!isRecordingId(id)) return notFound();
    const rec = getRecording(id);
    if (!rec || !audioExists(AUDIO_DIR, rec.id, rec.ext)) return notFound();

    const path = audioPath(AUDIO_DIR, rec.id, rec.ext);
    const size = statSync(path).size;
    const base = { ...PRIVATE, 'Content-Type': RECORDING_MIME[rec.ext], 'Accept-Ranges': 'bytes' };

    const range = parseRange(req.headers.get('range'), size);
    if (range === 'unsatisfiable') {
      return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } });
    }
    if (range === null) {
      const body = size === 0 ? new Uint8Array(0) : readSlice(path, 0, size - 1);
      return new Response(body, { status: 200, headers: { ...base, 'Content-Length': String(body.length) } });
    }
    const body = readSlice(path, range.start, range.end);
    return new Response(body, {
      status: 206,
      headers: {
        ...base,
        'Content-Length': String(body.length),
        'Content-Range': `bytes ${range.start}-${range.end}/${size}`,
      },
    });
  });

export async function GET(req: NextRequest, ctx: RouteContext<'/api/recordings/[id]/audio'>) {
  const { id } = await ctx.params;
  return serve(id)(req);
}
