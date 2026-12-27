/**
 * The images of the chat in Backblaze B2, by its S3 API (docs/chat-images-design.md). Four calls only: put, get, delete,
 * copy, signed here with AWS Signature Version 4 (node:crypto), without a library. Nothing lists the bucket.
 *
 *   live/<uuid>       an image of a message
 *   evidence/<uuid>   the copy that came with a report
 *
 * A put and a copy answer the version id of the file. Keep it: a delete without it only hides the file.
 *
 * Environment, on the server only: B2_S3_ENDPOINT, B2_BUCKET, B2_KEY_ID, B2_APPLICATION_KEY.
 * Never log a key, a signature, or the name of a file: B2Error holds none of them.
 */
import { createHash, createHmac } from 'node:crypto';

export const LIVE_PREFIX = 'live/';
export const EVIDENCE_PREFIX = 'evidence/';
const TIMEOUT_MS = 8000;
const FILE_NAME = /^(?:live|evidence)\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** not_ready: the environment is missing or wrong. missing: no such file. refused: the key, the permission or a daily cap. unavailable: try again later. */
export type B2Failure = 'not_ready' | 'missing' | 'refused' | 'unavailable';
export class B2Error extends Error {
  constructor(readonly kind: B2Failure, readonly status = 0) { super(`b2 ${kind}${status ? ` ${status}` : ''}`); }
}

interface Config { host: string; region: string; bucket: string; keyId: string; secret: string }
function config(): Config | null {
  const read = (name: string) => String(process.env[name] || '').trim();
  const [, host, region] = /^(?:https:\/\/)?(s3\.([a-z0-9-]+)\.backblazeb2\.com)\/?$/.exec(read('B2_S3_ENDPOINT')) ?? [];
  const bucket = read('B2_BUCKET');
  const keyId = read('B2_KEY_ID');
  const secret = read('B2_APPLICATION_KEY');
  return host && /^[A-Za-z0-9-]{6,63}$/.test(bucket) && keyId && secret ? { host, region, bucket, keyId, secret } : null;
}
export const b2Ready = (): boolean => config() !== null;

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest();
const encode = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
export const queryOf = (query: Record<string, string>): string =>
  Object.keys(query).sort().map((name) => `${encode(name)}=${encode(query[name])}`).join('&');

export interface ToSign {
  method: string; host: string;
  /** Encoded already. */
  path: string;
  query?: Record<string, string>; headers?: Record<string, string>; body?: Buffer;
  region: string; keyId: string; secret: string; now: Date;
}
/** The headers to send, with Authorization. All of them are signed. The host is not among them: fetch sends it. */
export function signedHeaders({ method, host, path, query = {}, headers = {}, body, region, keyId, secret, now }: ToSign): Record<string, string> {
  const time = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = time.slice(0, 8);
  const payload = sha256(body ?? '');
  const sent: Record<string, string> = { ...headers, 'x-amz-content-sha256': payload, 'x-amz-date': time };
  const signed = Object.entries({ ...sent, host }).map(([name, value]) => [name.toLowerCase(), value.trim()]).sort(([a], [b]) => (a < b ? -1 : 1));
  const names = signed.map(([name]) => name).join(';');
  const request = [method, path, queryOf(query), ...signed.map(([name, value]) => `${name}:${value}`), '', names, payload].join('\n');
  const scope = `${day}/${region}/s3/aws4_request`;
  const key = [region, 's3', 'aws4_request'].reduce<Buffer>((k, part) => hmac(k, part), hmac(`AWS4${secret}`, day));
  const signature = hmac(key, ['AWS4-HMAC-SHA256', time, scope, sha256(request)].join('\n')).toString('hex');
  return { ...sent, Authorization: `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${names}, Signature=${signature}` };
}

interface Call { headers?: Record<string, string>; query?: Record<string, string>; body?: Buffer }
interface Reply { status: number; headers: Headers; body: Buffer }

/** One call, and once more when B2 is busy or the connection broke. Not after a timeout: the player is waiting. */
async function call(method: string, name: string, { headers, query = {}, body }: Call = {}): Promise<Reply> {
  const to = config();
  if (!to) throw new B2Error('not_ready');
  if (!FILE_NAME.test(name)) throw new Error('not a name of an image');
  const path = `/${to.bucket}/${name}`;
  const asked = queryOf(query);
  for (let last = false; ; last = true) {
    let reply: Reply | null = null;
    try {
      const res = await fetch(`https://${to.host}${path}${asked ? `?${asked}` : ''}`, {
        method, body: body as BodyInit | undefined, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: signedHeaders({ ...to, method, path, query, headers, body, now: new Date() }),
      });
      reply = { status: res.status, headers: res.headers, body: Buffer.from(await res.arrayBuffer()) };
    } catch (e: any) {
      if (last || e?.name === 'TimeoutError') throw new B2Error('unavailable');
      continue;
    }
    if (reply.status >= 200 && reply.status < 300) return reply;
    if (reply.status === 404) throw new B2Error('missing', 404);
    if (reply.status < 500 && reply.status !== 429) throw new B2Error('refused', reply.status);
    if (last) throw new B2Error('unavailable', reply.status);
  }
}

function versionOf(reply: Reply): string {
  const version = reply.headers.get('x-amz-version-id');
  // Without it the file could never be deleted for good
  if (!version || version === 'null') throw new B2Error('unavailable', reply.status);
  return version;
}

/** Saves the file (encrypted already) and answers its version id. */
export async function putFile(name: string, file: Buffer): Promise<string> {
  return versionOf(await call('PUT', name, { body: file, headers: { 'content-type': 'application/octet-stream' } }));
}

/** `length` bytes from `start`: exactly these, or it throws. */
export async function getPart(name: string, version: string, start: number, length: number): Promise<Buffer> {
  if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(length) || length < 1) throw new Error('not a part of a file');
  const { status, body } = await call('GET', name, { query: { versionId: version }, headers: { range: `bytes=${start}-${start + length - 1}` } });
  // 200: the whole file, from a server that did not read the range
  const part = status === 206 ? body : body.subarray(start, start + length);
  if (part.length !== length) throw new B2Error('unavailable', status);
  return part;
}

/** For good. A file that is not there any more is deleted. */
export async function deleteFile(name: string, version: string): Promise<void> {
  if (!version) throw new Error('a delete needs the version');
  await call('DELETE', name, { query: { versionId: version } }).catch((e) => {
    if (!(e instanceof B2Error && e.kind === 'missing')) throw e;
  });
}

/** Inside B2, without the bytes coming here. Answers the version id of the copy. */
export async function copyFile(from: string, fromVersion: string, to: string): Promise<string> {
  const bucket = config()?.bucket;
  if (!bucket) throw new B2Error('not_ready');
  if (!FILE_NAME.test(from) || !fromVersion) throw new Error('not a name of an image');
  const reply = await call('PUT', to, { headers: { 'x-amz-copy-source': `/${bucket}/${from}?versionId=${encode(fromVersion)}` } });
  // S3 can answer 200 and then say in the body that it failed
  if (!reply.body.includes('CopyObjectResult')) throw new B2Error('unavailable', reply.status);
  return versionOf(reply);
}
