// Byte-range serving for the privileged media schemes (infinity-music, infinity-recording).
//
// Both schemes hand a local file to a Chromium media element. Answering a `Range` request with 206
// is what lets the element seek without pulling the whole file first, so the logic lives here once.

import fs from 'node:fs';
import { Readable } from 'node:stream';

/** Streams `file` to a protocol request as `type`, honouring a single `bytes=` range. */
export function serveMediaFile(request: Request, file: string, type: string): Response {
  const stat = fs.statSync(file);
  const match = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') || '');
  if (match && (match[1] || match[2])) {
    const start = match[1] ? Number(match[1]) : Math.max(0, stat.size - Number(match[2]));
    const end = match[2] && match[1] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
    if (!Number.isFinite(start) || start >= stat.size || end < start) {
      return new Response('Range not satisfiable', {
        status: 416,
        headers: { 'Content-Range': `bytes */${stat.size}` }
      });
    }
    return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })) as unknown as ReadableStream, {
      status: 206,
      headers: {
        'Content-Type': type,
        'Content-Length': String(end - start + 1),
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes'
      }
    });
  }
  return new Response(Readable.toWeb(fs.createReadStream(file)) as unknown as ReadableStream, {
    status: 200,
    headers: { 'Content-Type': type, 'Content-Length': String(stat.size), 'Accept-Ranges': 'bytes' }
  });
}
