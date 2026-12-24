const IMMUTABLE_EXT = /\.(?:avif|webp|png|ico|svg|woff2|bin|mp4)$/i;

// Static Assets always answers with the whole file. Safari only plays video
// from a server that honours byte ranges.
async function partial(response, headers, range) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!match || (!match[1] && !match[2])) return null;
  const body = await response.arrayBuffer();
  const size = body.byteLength;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  return new Response(body.slice(start, end + 1), { status: 206, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.hostname === 'www.marginss.com') {
      url.hostname = 'marginss.com';
      return Response.redirect(url.toString(), 301);
    }

    let assetPath = url.pathname;
    if (assetPath === '/' || assetPath === '') {
      assetPath = '/index.html';
    }

    const assetUrl = new URL(assetPath, url.origin);
    const response = await env.ASSETS.fetch(new Request(assetUrl, request));

    if (!response.ok && response.status !== 206 && response.status !== 304) {
      return response;
    }

    const headers = new Headers(response.headers);
    headers.set(
      'Cache-Control',
      IMMUTABLE_EXT.test(assetPath)
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=0, must-revalidate'
    );
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');

    if (assetPath.endsWith('.mp4')) {
      headers.set('Accept-Ranges', 'bytes');
      const range = request.headers.get('Range');
      if (range && request.method === 'GET' && response.status === 200) {
        // An unusable header falls through to the complete file.
        const part = await partial(response.clone(), headers, range);
        if (part) return part;
      }
    }

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
};
