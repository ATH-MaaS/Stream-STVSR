// Serve the original MP4 byte ranges from static parts under this project only.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

const base = new URL('videos/', self.registration.scope).href;
self.addEventListener('fetch', event => {
  const {request} = event;
  if (!['GET', 'HEAD'].includes(request.method) || !request.url.startsWith(base)) return;
  const match = /^([a-z0-9-]+)\/tiny-1440p\.mp4$/.exec(request.url.slice(base.length));
  if (match) event.respondWith(serve(request, match[1]));
});

function byteRange(header, size) {
  if (!header) return [0, size - 1];
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  return start <= end ? [start, end] : null;
}

async function serve(request, id) {
  const manifest = await fetch(base + 'parts.json');
  if (!manifest.ok) return manifest;
  const {partSize, clips} = await manifest.json();
  if (!Object.hasOwn(clips, id)) return new Response(null, {status: 404});
  const {size} = clips[id];
  const range = request.headers.get('Range');
  const bounds = byteRange(range, size);
  if (!bounds) {
    return new Response(null, {status: 416, headers: {'Content-Range': 'bytes */' + size}});
  }
  const [start, end] = bounds;
  const headers = new Headers({
    'Content-Type': 'video/mp4',
    'Accept-Ranges': 'bytes',
    'Content-Length': String(end - start + 1)
  });
  if (range) headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  const options = {status: range ? 206 : 200, headers};
  if (request.method === 'HEAD') return new Response(null, options);

  let offset = start;
  const controller = new AbortController();
  const stream = new ReadableStream({
    async pull(sink) {
      const index = Math.floor(offset / partSize);
      const name = String(index).padStart(3, '0') + '.bin';
      const url = base + id + '/tiny-1440p/' + name;
      const response = await fetch(url, {signal: controller.signal});
      if (!response.ok) throw new Error('Failed to load ' + url);
      const data = new Uint8Array(await response.arrayBuffer());
      const origin = index * partSize;
      if (data.length !== Math.min(partSize, size - origin)) throw new Error('Invalid part ' + name);
      const next = Math.min(origin + data.length, end + 1);
      sink.enqueue(data.subarray(offset - origin, next - origin));
      offset = next;
      if (offset > end) sink.close();
    },
    cancel() { controller.abort(); }
  });
  return new Response(stream, options);
}
