import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MS = 10 * 60 * 1000; // 10 minutes
const MIN_PASSWORD_LENGTH = 6;

// Ephemeral signing key fallback stays strictly in memory (never written to disk)
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

// First-run claimed admin credential hash (used only when process.env.ADMIN_PASSWORD is unset)
let claimedPasswordHash: string | null = null;
const revokedTokens = new Set<string>();
const failedAttempts = new Map<string, { count: number; lockedUntil: number }>();

function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, derived) => {
      if (err) return reject(err);
      resolve(`${salt}:${derived.toString('hex')}`);
    });
  });
}

function verifyPasswordHash(password: string, stored: string): Promise<boolean> {
  return new Promise((resolve) => {
    const [salt, keyHex] = stored.split(':');
    if (!salt || !keyHex) return resolve(false);
    const keyBuf = Buffer.from(keyHex, 'hex');
    crypto.scrypt(password, salt, keyBuf.length, (err, derived) => {
      if (err || derived.length !== keyBuf.length) return resolve(false);
      resolve(crypto.timingSafeEqual(derived, keyBuf));
    });
  });
}

function constantTimeEquals(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function getEnvAdminPassword(): string | null {
  const raw = process.env.ADMIN_PASSWORD?.trim();
  return raw && raw.length > 0 ? raw : null;
}

function getPasswordSource(): 'env' | 'claimed' | 'none' {
  if (getEnvAdminPassword()) return 'env';
  if (claimedPasswordHash) return 'claimed';
  return 'none';
}

function signSessionToken(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const nonce = crypto.randomBytes(16).toString('hex');
  const payload = Buffer.from(JSON.stringify({ role: 'admin', exp: expiresAt, jti: nonce })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

function verifySessionToken(token: string): boolean {
  if (!token || revokedTokens.has(token)) return false;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return false;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload || !sig) return false;

  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (sig.length !== expectedSig.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sig, 'utf8'), Buffer.from(expectedSig, 'utf8'))) {
    return false;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return decoded.role === 'admin' && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  return token.length > 0 ? token : null;
}

function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token || !verifySessionToken(token)) {
    res.status(401).json({ error: '登入已過期或尚未驗證，請重新輸入專員後台密碼。' });
    return;
  }
  next();
}

function getClientKey(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function checkRateLimit(key: string): { allowed: boolean; retryMinutes?: number } {
  const entry = failedAttempts.get(key);
  if (!entry) return { allowed: true };
  if (entry.lockedUntil > Date.now()) {
    const retryMinutes = Math.max(1, Math.ceil((entry.lockedUntil - Date.now()) / 60000));
    return { allowed: false, retryMinutes };
  }
  if (entry.lockedUntil > 0 && entry.lockedUntil <= Date.now()) {
    failedAttempts.delete(key);
  }
  return { allowed: true };
}

function recordFailedAttempt(key: string): void {
  const entry = failedAttempts.get(key) ?? { count: 0, lockedUntil: 0 };
  entry.count += 1;
  if (entry.count >= MAX_LOGIN_ATTEMPTS) {
    entry.lockedUntil = Date.now() + LOCKOUT_MS;
    entry.count = 0;
  }
  failedAttempts.set(key, entry);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Check whether an admin password is configured and whether the current Bearer token is valid
  app.get('/api/admin/status', (req, res) => {
    const source = getPasswordSource();
    const token = extractBearerToken(req);
    const authenticated = Boolean(token && verifySessionToken(token));
    res.json({
      configured: source !== 'none',
      source,
      authenticated,
    });
  });

  // First-run setup route: only permitted when ADMIN_PASSWORD env is unset and no claimed password exists yet
  app.post('/api/admin/setup', async (req, res) => {
    if (getEnvAdminPassword()) {
      res.status(409).json({ error: '系統已透過環境變數設定專員密碼，請直接登入。' });
      return;
    }
    if (claimedPasswordHash) {
      res.status(409).json({ error: '專員密碼已完成初始設定，請直接登入。' });
      return;
    }

    const { password } = req.body ?? {};
    if (typeof password !== 'string' || password.trim().length < MIN_PASSWORD_LENGTH) {
      res.status(400).json({ error: `請設定至少 ${MIN_PASSWORD_LENGTH} 個字元的專員密碼。` });
      return;
    }

    claimedPasswordHash = await hashPassword(password.trim());
    const session = signSessionToken();
    res.status(201).json({
      token: session.token,
      expiresAt: session.expiresAt,
      source: 'claimed',
    });
  });

  // Verify admin password on the server (env ADMIN_PASSWORD always overrides claimed fallback)
  app.post('/api/admin/login', async (req, res) => {
    const clientKey = getClientKey(req);
    const limit = checkRateLimit(clientKey);
    if (!limit.allowed) {
      res.status(429).json({
        error: `錯誤次數過多，請於約 ${limit.retryMinutes} 分鐘後再試。`,
      });
      return;
    }

    const source = getPasswordSource();
    if (source === 'none') {
      res.status(409).json({ error: '尚未設定專員後台密碼，請先完成首次密碼設定。' });
      return;
    }

    const { password } = req.body ?? {};
    if (typeof password !== 'string' || password.length === 0) {
      res.status(400).json({ error: '請輸入專員後台密碼。' });
      return;
    }

    let ok = false;
    const envPass = getEnvAdminPassword();
    if (envPass) {
      ok = constantTimeEquals(password, envPass);
    } else if (claimedPasswordHash) {
      ok = await verifyPasswordHash(password, claimedPasswordHash);
    }

    if (!ok) {
      recordFailedAttempt(clientKey);
      res.status(401).json({ error: '密碼不正確，請重新輸入。' });
      return;
    }

    failedAttempts.delete(clientKey);
    const session = signSessionToken();
    res.json({
      token: session.token,
      expiresAt: session.expiresAt,
      source,
    });
  });

  app.get('/api/admin/session', requireAdminAuth, (_req, res) => {
    res.json({ ok: true, source: getPasswordSource() });
  });

  app.post('/api/admin/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      revokedTokens.add(token);
      if (revokedTokens.size > 1000) {
        revokedTokens.clear();
      }
    }
    res.json({ ok: true });
  });

  app.post('/api/admin/change-password', requireAdminAuth, async (req, res) => {
    if (getEnvAdminPassword()) {
      res.status(400).json({
        error: '目前密碼由 Settings > Secrets 的 ADMIN_PASSWORD 環境變數管理，請至該面板修改。',
      });
      return;
    }

    const { currentPassword, newPassword } = req.body ?? {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
      res.status(400).json({ error: '請完整輸入目前密碼與新密碼。' });
      return;
    }
    if (newPassword.trim().length < MIN_PASSWORD_LENGTH) {
      res.status(400).json({ error: `新密碼至少需要 ${MIN_PASSWORD_LENGTH} 個字元。` });
      return;
    }
    if (!claimedPasswordHash || !(await verifyPasswordHash(currentPassword, claimedPasswordHash))) {
      res.status(401).json({ error: '目前密碼不正確。' });
      return;
    }

    claimedPasswordHash = await hashPassword(newPassword.trim());
    const oldToken = extractBearerToken(req);
    if (oldToken) revokedTokens.add(oldToken);
    const nextSession = signSessionToken();
    res.json({
      token: nextSession.token,
      expiresAt: nextSession.expiresAt,
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
