/**
 * npm run dev:test:https (scripts/dev-test.mjs --https): the local app on matin-test, open to the phones of the same network. The
 * microphone needs https, so a certificate is made for this one run, as in scripts/voice-samples.ts: the browser warns of it.
 *
 * The test accounts have known passwords, and Vite serves the files of the project. So another device enters only with the key that
 * is in its address: it is kept there in a cookie. This computer itself needs no key.
 *
 * Nothing here is used by npm run dev:test, npm run dev or the build: vite.config.ts asks for it only with MATIN_DEV_HTTPS_DIR,
 * which dev-test.mjs alone sets, after its checks.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';

const COOKIE = 'matin_trial';
const HOME = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/;

/** The address of this computer on the Wi-Fi or the cable. Not of a VPN when there is another. */
export function lanAddress(interfaces = networkInterfaces()) {
  const all = Object.entries(interfaces).flatMap(([name, list]) => (list || []).filter((n) => n.family === 'IPv4' && !n.internal).map((n) => ({ name, address: n.address })));
  const score = ({ name, address }) => (/^(en|eth|wl)/.test(name) ? 2 : 0) + (HOME.test(address) ? 1 : 0);
  return all.sort((a, b) => score(b) - score(a))[0]?.address;
}

/** Another server on localhost would answer in place of this one, although the two can start together. */
export async function isPortBusy(port) {
  const answers = (host) => new Promise((done) => {
    const socket = connect({ port, host });
    const end = (busy) => { socket.destroy(); done(busy); };
    socket.once('connect', () => end(true)).once('error', () => end(false)).setTimeout(1000, () => end(false));
  });
  return (await Promise.all(['127.0.0.1', '::1'].map(answers))).some(Boolean);
}

/** In a temporary folder of this computer, for this run. remove() when it stops. */
export function makeCertificate(address) {
  const dir = mkdtempSync(join(tmpdir(), 'matin-https-'));
  const remove = () => rmSync(dir, { recursive: true, force: true });
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2', '-subj', '/CN=matin-test-local',
      '-addext', `subjectAltName=DNS:localhost,IP:127.0.0.1${address ? `,IP:${address}` : ''}`, '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });
  } catch (e) {
    remove();
    throw e;
  }
  return { dir, key: randomBytes(4).toString('hex'), remove };
}

/** For another device: /<key> once, then its cookie. */
export function gate(key) {
  return (req, res, next) => {
    if (['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return next();
    if ((req.headers.cookie || '').split(/;\s*/).includes(`${COOKIE}=${key}`)) return next();
    const right = req.url.split('?')[0].replace(/\/$/, '') === `/${key}`;
    res.writeHead(right ? 302 : 403, {
      'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store',
      ...(right ? { Location: '/', 'Set-Cookie': `${COOKIE}=${key}; Path=/; HttpOnly; Secure; SameSite=Lax` } : {}),
    });
    return res.end(right ? '' : 'افتح العنوان كاملاً كما يظهر في الطرفية، مع الرمز في آخره.');
  };
}

/** What vite.config.ts adds. */
export function viteHttps(dir, key) {
  if (!key) throw new Error('MATIN_DEV_HTTPS_KEY is missing');
  return {
    plugin: { name: 'matin-test-gate', configureServer(server) { server.middlewares.use(gate(key)); } },
    server: {
      https: { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) },
      // Empty: Vite then speaks HTTP/1.1, as without https, so the handlers of /api get the same requests
      proxy: {},
      // A phone that slept would lose the connection of the live updates, and reload in the middle of a trial
      hmr: false,
      ws: false,
    },
  };
}
