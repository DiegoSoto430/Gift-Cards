import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ADMIN_PASSWORD, SESSION_SECRET,
        SUPABASE_BUCKET: BUCKET = 'cards', PORT = 3000 } = process.env;
for (const k of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ADMIN_PASSWORD', 'SESSION_SECRET']) {
  if (!process.env[k]) { console.error(`Falta la variable de entorno ${k}`); process.exit(1); }
}

// La llave service_role vive SOLO aquí (servidor). Nunca se envía al navegador.
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const pub = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');

const app = express();
app.set('trust proxy', 1);              // Render va detrás de un proxy HTTPS
app.disable('x-powered-by');
app.use(express.json({ limit: '10kb' }));
app.use((req, res, next) => { res.set('X-Robots-Tag', 'noindex, nofollow'); next(); });

const slug = s => String(s || 'giftcard').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'giftcard';
const fail = (res, e) => { console.error(e); res.status(500).json({ error: 'Error del servidor' }); };

// ---------- Sesión de administrador (cookie firmada) ----------
const COOKIE = 'gl_session', MAX_AGE = 7 * 24 * 3600;
const sign = v => crypto.createHmac('sha256', SESSION_SECRET).update(v).digest('base64url');
const safeEq = (a, b) => crypto.timingSafeEqual(
  crypto.createHash('sha256').update(String(a)).digest(), crypto.createHash('sha256').update(String(b)).digest());
const makeToken = () => { const p = Buffer.from(JSON.stringify({ exp: Date.now() + MAX_AGE * 1000 })).toString('base64url'); return `${p}.${sign(p)}`; };
function isAdmin(req) {
  const c = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(COOKIE + '='));
  if (!c) return false;
  const [p, sig] = c.slice(COOKIE.length + 1).split('.');
  if (!p || !sig || !safeEq(sig, sign(p))) return false;
  try { return JSON.parse(Buffer.from(p, 'base64url').toString()).exp > Date.now(); } catch { return false; }
}
const requireAdmin = (req, res, next) => isAdmin(req) ? next() : res.status(401).json({ error: 'No autorizado' });

const tries = new Map();                // límite simple de intentos de login por IP
app.post('/api/login', (req, res) => {
  const now = Date.now(), t = tries.get(req.ip), live = t && t.reset > now;
  if (live && t.n >= 10) return res.status(429).json({ error: 'Demasiados intentos. Intenta en 15 minutos.' });
  if (!safeEq(req.body?.password ?? '', ADMIN_PASSWORD)) {
    tries.set(req.ip, { n: (live ? t.n : 0) + 1, reset: live ? t.reset : now + 15 * 60e3 });
    return res.status(401).json({ error: 'Contraseña incorrecta' });
  }
  tries.delete(req.ip);
  res.set('Set-Cookie', `${COOKIE}=${makeToken()}; Max-Age=${MAX_AGE}; Path=/; HttpOnly; SameSite=Lax${req.secure ? '; Secure' : ''}`);
  res.json({ ok: true });
});
app.post('/api/logout', (req, res) => {
  res.set('Set-Cookie', `${COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax`);
  res.json({ ok: true });
});
app.get('/api/me', (req, res) => isAdmin(req) ? res.json({ ok: true }) : res.status(401).json({ ok: false }));

// ---------- API de administrador ----------
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 2 } });
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

app.get('/api/admin/designs', requireAdmin, async (req, res) => {
  const { data, error } = await supabase.from('designs').select('id,name,share_token,created_at').order('created_at', { ascending: false });
  if (error) return fail(res, error);
  res.json(data);
});

app.post('/api/admin/designs', requireAdmin, upload.fields([{ name: 'front', maxCount: 1 }, { name: 'back', maxCount: 1 }]), async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80) || 'Sin nombre';
  const f = req.files?.front?.[0], b = req.files?.back?.[0];
  if (!f || !b) return res.status(400).json({ error: 'Faltan las imágenes de frente y reverso' });
  if (!EXT[f.mimetype] || !EXT[b.mimetype]) return res.status(400).json({ error: 'Solo se aceptan imágenes PNG, JPG o WebP' });
  const id = crypto.randomUUID();
  const fp = `${id}/front.${EXT[f.mimetype]}`, bp = `${id}/back.${EXT[b.mimetype]}`;
  const put = (p, file) => supabase.storage.from(BUCKET).upload(p, file.buffer, { contentType: file.mimetype });
  const [r1, r2] = await Promise.all([put(fp, f), put(bp, b)]);
  if (r1.error || r2.error) { await supabase.storage.from(BUCKET).remove([fp, bp]); return fail(res, r1.error || r2.error); }
  const row = { id, name, front_path: fp, back_path: bp, share_token: crypto.randomBytes(24).toString('hex') };
  const { error } = await supabase.from('designs').insert(row);
  if (error) { await supabase.storage.from(BUCKET).remove([fp, bp]); return fail(res, error); }
  res.status(201).json({ id, name, share_token: row.share_token });
});

app.delete('/api/admin/designs/:id', requireAdmin, async (req, res) => {
  const { data, error } = await supabase.from('designs').select('front_path,back_path').eq('id', req.params.id).single();
  if (error || !data) return res.status(404).json({ error: 'No existe' });
  await supabase.storage.from(BUCKET).remove([data.front_path, data.back_path]);
  const { error: e2 } = await supabase.from('designs').delete().eq('id', req.params.id);
  if (e2) return fail(res, e2);
  res.json({ ok: true });
});

// ---------- API pública (la protege el token secreto del enlace) ----------
const TOKEN = /^[a-f0-9]{48}$/;
async function byToken(token) {
  if (!TOKEN.test(token)) return null;
  const { data } = await supabase.from('designs').select('name,front_path,back_path').eq('share_token', token).maybeSingle();
  return data;
}
app.get('/api/public/:token', async (req, res) => {
  const d = await byToken(req.params.token);
  if (!d) return res.status(404).json({ error: 'Enlace no válido' });
  res.set('Cache-Control', 'no-store').json({ name: d.name });
});
app.get('/api/public/:token/:side(front|back)', async (req, res) => {
  const d = await byToken(req.params.token);
  if (!d) return res.status(404).end();
  const p = req.params.side === 'front' ? d.front_path : d.back_path;
  const { data, error } = await supabase.storage.from(BUCKET).download(p);
  if (error) return res.status(404).end();
  const ext = p.split('.').pop();
  res.set({ 'Content-Type': { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[ext] || 'application/octet-stream',
            'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
  if (req.query.download) res.set('Content-Disposition', `attachment; filename="${slug(d.name)}-${req.params.side === 'front' ? 'frente' : 'reverso'}.${ext}"`);
  res.send(Buffer.from(await data.arrayBuffer()));
});

// ---------- Páginas ----------
app.get('/healthz', (req, res) => res.send('ok'));
app.get('/c/:token', (req, res) => res.sendFile(path.join(pub, 'cliente.html')));   // enlace del cliente
app.use(express.static(pub, {
  index: 'index.html', maxAge: 0,
  setHeaders: (res, f) => { if (f.endsWith('.webp')) res.set('Cache-Control', 'public, max-age=86400'); },
}));                // "/" = panel de trabajo

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Cada imagen debe pesar máximo 15 MB' : 'Error al subir archivos' });
  fail(res, err);
});
app.listen(PORT, () => console.log(`Servidor listo en el puerto ${PORT}`));
