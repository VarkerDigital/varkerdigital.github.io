// Keeps the site usable on a weak or lost connection. Pages always come from the network first, so an update is
// never held back; the glide films are left to the browser, because they are large.
const CACHE = 'vd-1';
const OFFLINE = '/offline/';

const keep = async (key, reply) => {
  if (!reply.ok) return;
  // a browser refuses to open a kept page that still says it was reached through a redirect (/work to /work/)
  const plain = reply.redirected ? new Response(reply.body, { headers: reply.headers }) : reply;
  await (await caches.open(CACHE)).put(key, plain).catch(() => {});
};

// the offline page with everything it needs: its styles and scripts carry a new name on every build
async function pack() {
  const cache = await caches.open(CACHE);
  const reply = await fetch(OFFLINE, { cache: 'reload' });
  if (!reply.ok) throw new Error(`offline page: ${reply.status}`);
  const files = new Set();
  const read = async (text) => {
    for (const [, name] of text.matchAll(/["'(](?:\/_astro\/|\.\/)([\w.-]+\.(?:js|css))["')]/g)) {
      if (files.has(name)) continue;
      files.add(name);
      const file = await fetch(`/_astro/${name}`);
      if (!file.ok) continue;
      await cache.put(`/_astro/${name}`, file.clone());
      if (name.endsWith('.js')) await read(await file.text());
    }
  };
  await read(await reply.clone().text());
  await cache.addAll(['/film/shop-2.webp', '/film/shop-2-tall.webp', '/fonts/chillax-600.woff2', '/fonts/switzer-400.woff2']);
  await cache.put(OFFLINE, reply);
}

self.addEventListener('install', (e) => e.waitUntil(pack().then(() => self.skipWaiting())));

self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  ),
);

async function page(e, path) {
  const key = path.endsWith('/') ? path : `${path}/`;
  try {
    const reply = await fetch(e.request);
    e.waitUntil(keep(key, reply.clone()));
    return reply;
  } catch {
    return (await caches.match(key)) || (await caches.match(OFFLINE)) || Response.error();
  }
}

async function file(e, path) {
  const had = await caches.match(path);
  // a built file never changes under the same name
  if (had && path.startsWith('/_astro/')) return had;
  const fresh = fetch(e.request).then((reply) => {
    e.waitUntil(keep(path, reply.clone()));
    return reply;
  });
  if (!had) return fresh;
  e.waitUntil(fresh.catch(() => {}));
  return had;
}

self.addEventListener('fetch', (e) => {
  const { origin, pathname } = new URL(e.request.url);
  if (e.request.method !== 'GET' || origin !== location.origin) return;
  if (!/\.\w+$/.test(pathname)) e.respondWith(page(e, pathname));
  else if (/\.(?:js|css|webp|woff2|svg|png)$/.test(pathname) && pathname !== '/sw.js') e.respondWith(file(e, pathname));
});
