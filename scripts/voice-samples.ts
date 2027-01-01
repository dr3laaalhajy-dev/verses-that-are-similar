/**
 * What do the real devices record? Stage 1 of the voice messages (docs/voice-messages-design.md): a page to open on a phone, a
 * tablet and a computer of the same network. It records in every kind the device has, and each file goes through the check of the
 * server (chatVoiceFile.ts) here. Every device can then play the recordings of the others.
 *
 *   node --import tsx scripts/voice-samples.ts
 *
 * It reads no env file, and talks to no database and no service. The microphone needs https, so it makes a certificate for this one
 * run: the browser warns of it. It takes the port of the local app, 3002, which must be stopped first. Only who has the address with
 * its key can open it. The recordings stay in a temporary folder of this computer, and are deleted when it stops; the table of the
 * results, without any sound, is written there too and stays (--keep keeps the recordings).
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { VOICE_LIMITS, VOICE_MIME, cleanVoice } from '../api/_lib/chatVoiceFile.js';

const PORT = 3002;
const keep = process.argv.includes('--keep');
const dir = mkdtempSync(join(tmpdir(), 'matin-voice-'));
const key = randomBytes(6).toString('hex');
const address = Object.values(networkInterfaces()).flat().find((n) => n && n.family === 'IPv4' && !n.internal)?.address;

interface Sample { id: number; device: string; asked: string; type: string; heard: string[]; said: number; raw: Buffer; result: ReturnType<typeof cleanVoice> }
const samples: Sample[] = [];
const kbps = (bytes: number, ms: number) => Math.round((bytes * 8) / ms);
const row = ({ raw, result, heard, ...s }: Sample) => ({
  ...s, bytes: raw.length, head: raw.toString('hex', 0, 4) === '1a45dfa3' ? 'webm' : raw.toString('latin1', 4, 8) === 'ftyp' ? 'mp4' : raw.toString('latin1', 0, 4),
  ok: result.ok, ...(result.ok === true ? { kind: result.kind, ms: result.ms, kbps: kbps(raw.length, result.ms) } : { reason: result.reason }), heard,
});
const report = () => writeFileSync(join(dir, 'results.json'), JSON.stringify(samples.map(row), null, 2));

const page = () => `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>قياس التسجيل</title><style>
body{font:16px/1.7 system-ui;margin:0 auto;max-width:640px;padding:16px;background:#faf8f2;color:#1c1917}h1{font-size:20px}h2{font-size:17px;margin-top:28px}
button{font:inherit;font-weight:700;min-height:48px;padding:0 18px;border-radius:14px;border:1px solid #064e3b;background:#fff;color:#064e3b;margin:4px 0 4px 6px}
button.on{background:#b91c1c;border-color:#b91c1c;color:#fff}button:disabled{opacity:.4}input{font:inherit;padding:10px;border-radius:12px;border:1px solid #d6d3d1;width:100%;box-sizing:border-box}
.s{background:#fff;border:1px solid #e7e0cc;border-radius:14px;padding:12px;margin:10px 0}.no{color:#b91c1c;font-weight:700}.ok{color:#065f46;font-weight:700}
#bars{display:flex;gap:3px;align-items:center;height:56px;direction:ltr}#bars i{flex:1;background:#065f46;border-radius:2px;min-height:3px}small{color:#57534e}#say{min-height:28px;font-weight:700}
</style><h1>قياس التسجيل الصوتي</h1>
<p>اكتب اسم الجهاز، ثم سجّل بكل زر. تكلّم بصوت عادي.</p><input id="device" placeholder="مثال: آيفون" maxlength="40" aria-label="اسم الجهاز">
<h2>سجّل</h2><div id="kinds"></div><div id="bars" aria-hidden="true"></div><p id="say" role="status"></p>
<h2>التسجيلات من كل الأجهزة</h2><p><small>شغّل كل تسجيل على كل جهاز، ثم اضغط "سمعته" أو "لم يعمل".</small></p><button id="again">تحديث القائمة</button><div id="list"></div>
<script>
const at=(p)=>'/${key}/'+p,$=(id)=>document.getElementById(id);let running=null;
const name=()=>$('device').value.trim();try{$('device').value=localStorage.getItem('voice-device')||''}catch{}
$('device').oninput=()=>{try{localStorage.setItem('voice-device',name())}catch{}};
const KINDS=[['audio/webm;codecs=opus',32000],['audio/mp4;codecs=mp4a.40.2',48000],['audio/mp4',48000],['audio/mp4;codecs=opus',32000],['audio/ogg;codecs=opus',32000],['',32000]];
for(let i=0;i<40;i++)$('bars').append(document.createElement('i'));
const say=(t)=>{$('say').textContent=t};
if(!window.MediaRecorder||!navigator.mediaDevices)say('هذا المتصفح لا يسجّل، أو أن الصفحة ليست https');
else for(const [type,rate] of KINDS){const b=document.createElement('button');b.textContent=(type||'الافتراضي للجهاز');b.dir='ltr';
 if(type&&!MediaRecorder.isTypeSupported(type)){b.disabled=true;b.textContent+=' (غير مدعوم)'}
 b.onclick=()=>running?running():record(b,type,rate);$('kinds').append(b)}
async function record(b,type,rate){
 if(!name()){say('اكتب اسم الجهاز أولاً');return}
 let stream;const asked=performance.now();try{stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}})}catch(e){say('تعذر المايك: '+e.name);return}
 const ready=Math.round(performance.now()-asked);let rec;try{rec=new MediaRecorder(stream,{...(type?{mimeType:type}:{}),audioBitsPerSecond:rate})}catch(e){stream.getTracks().forEach(t=>t.stop());say('لم يبدأ: '+e.name);return}
 const parts=[];rec.ondataavailable=(e)=>e.data.size&&parts.push(e.data);
 const ctx=new (window.AudioContext||window.webkitAudioContext)();const an=ctx.createAnalyser();an.fftSize=1024;ctx.createMediaStreamSource(stream).connect(an);const wave=new Uint8Array(an.fftSize),levels=[];
 let start=performance.now(),timer;
 const stop=()=>{if(rec.state!=='inactive')rec.stop()};
 rec.onstart=()=>{start=performance.now();b.classList.add('on');timer=setInterval(()=>{an.getByteTimeDomainData(wave);let p=0;for(const v of wave)p=Math.max(p,Math.abs(v-128));levels.push(p);
  const now=levels.slice(-40);[...$('bars').children].forEach((i,n)=>{i.style.height=Math.max(5,(now[now.length-40+n]||0)/128*100)+'%'});
  const s=(performance.now()-start)/1000;say('يسجّل '+s.toFixed(1)+' ث. اضغط الزر نفسه للإيقاف. المايك بدأ خلال '+ready+' ملّي ثانية');if(s>=60)stop()},100)};
 rec.onerror=(e)=>say('خطأ في التسجيل: '+(e.error&&e.error.name));
 rec.onstop=async()=>{clearInterval(timer);b.classList.remove('on');running=null;stream.getTracks().forEach(t=>t.stop());ctx.close();const said=Math.round(performance.now()-start);
  const file=new Blob(parts);if(!levels.some(v=>v>3))say('المايك صامت؟');else say('يُفحص');
  const r=await fetch(at('sample')+'?'+new URLSearchParams({device:name(),asked:type,type:rec.mimeType,said}),{method:'POST',body:file}).catch(()=>null);say(r&&r.ok?'انتهى الفحص':'لم يصل إلى الكمبيوتر');list()};
 running=stop;rec.start()}
const p=(tag,text,cls)=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e};
async function list(){const r=await fetch(at('list')).catch(()=>null);if(!r)return;const all=await r.json();$('list').replaceChildren(...all.reverse().map(s=>{
 const d=document.createElement('div');d.className='s';d.append(p('div',s.id+'. '+s.device+' - '+(s.asked||'الافتراضي')),p('div',s.ok?'مقبول: '+s.kind+'، '+(s.ms/1000).toFixed(1)+' ث، '+Math.round(s.bytes/1024)+'KB، '+s.kbps+'kbps':'مرفوض: '+s.reason+' ('+s.head+'، '+Math.round(s.bytes/1024)+'KB)',s.ok?'ok':'no'),p('small','مدة الزر: '+(s.said/1000).toFixed(1)+' ث. '+s.type+(s.heard.length?'. '+s.heard.join('، '):'')));
 if(s.ok){const row=document.createElement('div');const play=p('button','تشغيل');play.onclick=async()=>{try{const b=await (await fetch(at('sound/'+s.id))).blob();const a=new Audio(URL.createObjectURL(b));a.onended=()=>play.textContent='انتهى';a.onerror=()=>play.textContent='لا يعمل هنا';play.textContent='يعمل';await a.play()}catch(e){play.textContent='لا يعمل: '+e.name}};
  const tell=(ok)=>{const b=p('button',ok?'سمعته':'لم يعمل');b.onclick=async()=>{if(!name()){say('اكتب اسم الجهاز أولاً');return}await fetch(at('heard')+'?'+new URLSearchParams({id:s.id,device:name(),ok:ok?1:0}),{method:'POST'});list()};return b};row.append(play,tell(true),tell(false));d.append(row)}
 return d}))}
$('again').onclick=list;list();
</script></html>`;

const clean = (value: string | null, max: number) => (value || '').replace(/[\u0000-\u001f<>]/g, '').slice(0, max);
execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2', '-subj', '/CN=matin-voice-trial',
  '-addext', `subjectAltName=DNS:localhost${address ? `,IP:${address}` : ''}`, '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });

const server = createServer({ key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) }, (req, res) => {
  const url = new URL(req.url || '/', 'https://x');
  const [, secret, action, id] = url.pathname.split('/');
  const answer = (status: number, body: string | Buffer = '', type = 'text/plain; charset=utf-8') => res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).end(body);
  if (secret !== key) return answer(404);
  if (req.method === 'GET' && !action) return answer(200, page(), 'text/html; charset=utf-8');
  if (req.method === 'GET' && action === 'list') return answer(200, JSON.stringify(samples.map(row)), 'application/json');
  if (req.method === 'GET' && action === 'sound') {
    const result = samples.find((s) => s.id === Number(id))?.result;
    // As the listener will get it: after the check
    return result?.ok === true ? answer(200, result.bytes, VOICE_MIME[result.kind]) : answer(404);
  }
  if (req.method === 'POST' && action === 'heard') {
    const sample = samples.find((s) => s.id === Number(url.searchParams.get('id')));
    const device = clean(url.searchParams.get('device'), 40);
    if (!sample || !device) return answer(404);
    sample.heard = [...sample.heard.filter((h) => !h.startsWith(`${device}: `)), `${device}: ${url.searchParams.get('ok') === '1' ? 'سمعه' : 'لم يعمل'}`];
    report();
    return answer(200);
  }
  if (req.method !== 'POST' || action !== 'sample') return answer(404);
  const parts: Buffer[] = [];
  let size = 0;
  req.on('data', (part: Buffer) => { size += part.length; if (size > 3_000_000) req.destroy(); else parts.push(part); });
  req.on('end', () => {
    const raw = Buffer.concat(parts);
    const sample: Sample = { id: samples.length + 1, device: clean(url.searchParams.get('device'), 40), asked: clean(url.searchParams.get('asked'), 60), type: clean(url.searchParams.get('type'), 60), heard: [], said: Number(url.searchParams.get('said')) || 0, raw, result: cleanVoice(raw) };
    samples.push(sample);
    writeFileSync(join(dir, `${sample.id}.bin`), raw);
    report();
    const r = row(sample);
    console.log(`${sample.id}. ${sample.device} | ${sample.asked || 'default'} | ${r.ok ? `مقبول ${r.kind} ${r.ms}ms ${r.kbps}kbps` : `مرفوض ${r.reason}`} | ${raw.length} bytes | الزر ${sample.said}ms`);
    answer(200);
  });
});
server.on('error', (e: any) => { console.error(e.code === 'EADDRINUSE' ? `المنفذ ${PORT} مشغول. أوقف خادم متين أولاً بـ Ctrl+C في نافذته.` : `لم يبدأ: ${e.code}`); rmSync(dir, { recursive: true, force: true }); process.exit(1); });
server.listen(PORT, () => {
  console.log(`صفحة القياس تعمل. الحد ${VOICE_LIMITS.maxBytes / 1024}KB و60 ثانية.\n`);
  console.log(`على هذا الكمبيوتر:          https://localhost:${PORT}/${key}/`);
  console.log(address ? `على التابلت والآيفون:       https://${address}:${PORT}/${key}/` : 'لا توجد شبكة: صل الكمبيوتر بالواي فاي نفسه وأعد التشغيل.');
  console.log(`\nالنتائج: ${join(dir, 'results.json')}\nللإيقاف: Ctrl+C`);
});
const stop = () => {
  for (const name of ['key.pem', 'cert.pem', ...(keep ? [] : samples.map((s) => `${s.id}.bin`))]) rmSync(join(dir, name), { force: true });
  if (samples.length === 0) rmSync(dir, { recursive: true, force: true });
  else console.log(`\n${keep ? 'بقيت التسجيلات' : 'حُذفت التسجيلات'}. النتائج بلا صوت: ${join(dir, 'results.json')}`);
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
