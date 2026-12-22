import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MS = 10 * 60 * 1000; // 10 minutes
const MIN_PASSWORD_LENGTH = 6;

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const DB_FILE_PATH = path.resolve(DATA_DIR, 'store.json');
if (!DB_FILE_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid DATA_DIR path configuration.');
}

const VALID_VEHICLE_TYPES = new Set(['Van', '5.5噸', '9噸']);
const VALID_STATUSES = new Set(['pending_review', 'uid_issue', 'ready_to_provision', 'completed']);

const HKZM_APP_DEFAULT_URL =
  'https://express.bascglb.com/upload//app/96ec6f166806acc3b779151c35ee9573.apk';

const THIRD_APP_DEFAULT_URL =
  'http://kd.hyuusoft.com/dowloadapk.html?url=https://hyuu.oss-cn-shenzhen.aliyuncs.com/apk/guoji.apk';

interface ManagedAppConfig {
  enabled: boolean;
  visibleToDrivers?: boolean;
  name: string;
  downloadHint: string;
  downloadUrl: string;
  reminder: string;
}

interface DriverApplication {
  id: string;
  createdAt: string;
  updatedAt: string;
  driverName: string;
  phone: string;
  licensePlate: string;
  fleetName: string;
  vehicleType: 'Van' | '5.5噸' | '9噸';
  emailOrPhoneConfirmed: boolean;
  pddUid: string;
  hkzmAppDownloadedConfirmed: boolean;
  thirdAppConfirmed: boolean;
  status: 'pending_review' | 'uid_issue' | 'ready_to_provision' | 'completed';
  hkzmAccount: string;
  hkzmTempPassword: string;
  thirdAppAccount: string;
  thirdAppTempPassword: string;
  specialistNote: string;
}

interface ServerStore {
  applications: DriverApplication[];
  secondAppConfig: ManagedAppConfig;
  thirdAppConfig: ManagedAppConfig;
  claimedPasswordHash: string | null;
}

const DEFAULT_SECOND_APP_CONFIG: ManagedAppConfig = {
  enabled: true,
  name: '港珠澳快運 App（Android APK）',
  downloadHint:
    '下載後請允許瀏覽器「安裝未知應用程式」以完成安裝；登入帳號將由我司後台配置後發送。',
  downloadUrl: HKZM_APP_DEFAULT_URL,
  reminder: '我已下載並安裝「港珠澳快運 App」，等待專員開通後提供帳號',
};

const DEFAULT_THIRD_APP_CONFIG: ManagedAppConfig = {
  enabled: true,
  visibleToDrivers: true,
  name: '第 3 個指定 App（國際配送端）',
  downloadHint:
    '請點擊下方連結下載並安裝 Android APK，安裝完成後等待忠迅物流有限公司於後台開通帳戶並提供登入資料。',
  downloadUrl: THIRD_APP_DEFAULT_URL,
  reminder: '我已下載並安裝此 App，了解需由忠迅物流有限公司開通帳戶後提供登入資料。',
};

function isAppVisibleToDrivers(config: ManagedAppConfig): boolean {
  return config.enabled && config.visibleToDrivers !== false;
}

function createDemoApplications(): DriverApplication[] {
  return [
    {
      id: 'ZX-20261220-001',
      createdAt: '2026-12-20T09:12:00+08:00',
      updatedAt: '2026-12-20T09:15:00+08:00',
      driverName: '陳志豪',
      phone: '9123 4567',
      licensePlate: 'VG 8821',
      fleetName: '迅達車隊',
      vehicleType: 'Van',
      emailOrPhoneConfirmed: true,
      pddUid: '194655701',
      hkzmAppDownloadedConfirmed: true,
      thirdAppConfirmed: true,
      status: 'ready_to_provision',
      hkzmAccount: '',
      hkzmTempPassword: '',
      thirdAppAccount: '',
      thirdAppTempPassword: '',
      specialistNote: '示範案件：UID 與車輛資料齊全，可直接於後台開通帳戶。',
    },
    {
      id: 'ZX-20261219-018',
      createdAt: '2026-12-19T17:25:00+08:00',
      updatedAt: '2026-12-19T18:10:00+08:00',
      driverName: '李偉強',
      phone: '6812 3304',
      licensePlate: 'WZ 7753',
      fleetName: '順安跨境車隊',
      vehicleType: '9噸',
      emailOrPhoneConfirmed: true,
      pddUid: '183920446',
      hkzmAppDownloadedConfirmed: true,
      thirdAppConfirmed: true,
      status: 'completed',
      hkzmAccount: 'ZX_WZ7753',
      hkzmTempPassword: 'Zx@7753Init（首次登入請修改密碼）',
      thirdAppAccount: 'gj_wz7753',
      thirdAppTempPassword: 'Gj@7753（首次登入請修改密碼）',
      specialistNote: '示範案件：已完成港珠澳快運與第 3 個 App 開戶。',
    },
  ];
}

// Ephemeral signing key fallback stays strictly in memory (never written to disk)
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const revokedTokens = new Set<string>();
const failedAttempts = new Map<string, { count: number; lockedUntil: number }>();

let storeCache: ServerStore | null = null;
let writeQueue: Promise<void> = Promise.resolve();

async function ensureStoreLoaded(): Promise<ServerStore> {
  if (storeCache) return storeCache;
  await fsp.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fsp.readFile(DB_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ServerStore>;
    storeCache = {
      applications: Array.isArray(parsed.applications) ? parsed.applications : [],
      secondAppConfig: {
        ...DEFAULT_SECOND_APP_CONFIG,
        ...(parsed.secondAppConfig && typeof parsed.secondAppConfig === 'object' ? parsed.secondAppConfig : {}),
      },
      thirdAppConfig: {
        ...DEFAULT_THIRD_APP_CONFIG,
        ...(parsed.thirdAppConfig && typeof parsed.thirdAppConfig === 'object' ? parsed.thirdAppConfig : {}),
        visibleToDrivers:
          parsed.thirdAppConfig && typeof parsed.thirdAppConfig === 'object'
            ? parsed.thirdAppConfig.visibleToDrivers !== false
            : true,
      },
      claimedPasswordHash: typeof parsed.claimedPasswordHash === 'string' ? parsed.claimedPasswordHash : null,
    };
  } catch {
    storeCache = {
      applications: [],
      secondAppConfig: { ...DEFAULT_SECOND_APP_CONFIG },
      thirdAppConfig: { ...DEFAULT_THIRD_APP_CONFIG },
      claimedPasswordHash: null,
    };
    await persistStoreAtomic(storeCache);
  }
  return storeCache;
}

function persistStoreAtomic(snapshot: ServerStore): Promise<void> {
  const job = writeQueue.then(async () => {
    await fsp.mkdir(DATA_DIR, { recursive: true });
    const tmpPath = path.resolve(DATA_DIR, `store.${process.pid}.${Date.now()}.tmp`);
    if (!tmpPath.startsWith(DATA_DIR + path.sep)) {
      throw new Error('Invalid temp store path.');
    }
    await fsp.writeFile(tmpPath, JSON.stringify(snapshot, null, 2), { encoding: 'utf8', mode: 0o600 });
    await fsp.rename(tmpPath, DB_FILE_PATH);
  });
  writeQueue = job.catch(() => {});
  return job;
}

function isSafeHttpUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true; // optional empty URL allowed
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function sanitizeText(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.trim().slice(0, maxLen);
}

function normalizeForMatch(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '');
}

function generateServerCaseId(existing: DriverApplication[]): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const prefix = `ZX-${y}${m}${d}-`;
  const todayNumbers = existing
    .filter((a) => a.id.startsWith(prefix))
    .map((a) => parseInt(a.id.slice(prefix.length), 10))
    .filter((n) => !Number.isNaN(n));
  const next = todayNumbers.length > 0 ? Math.max(...todayNumbers) + 1 : 1;
  return `${prefix}${String(next).padStart(3, '0')}`;
}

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

function getPasswordSource(store: ServerStore): 'env' | 'claimed' | 'none' {
  if (getEnvAdminPassword()) return 'env';
  if (store.claimedPasswordHash) return 'claimed';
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
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim().length > 0) return cfIp.trim();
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
  await ensureStoreLoaded();

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // ===== Public Config & Driver Endpoints =====

  app.get('/api/config/apps', async (_req, res) => {
    const store = await ensureStoreLoaded();
    res.json({
      secondAppConfig: store.secondAppConfig,
      thirdAppConfig: store.thirdAppConfig,
    });
  });

  app.get('/api/config/third-app', async (_req, res) => {
    const store = await ensureStoreLoaded();
    res.json({ thirdAppConfig: store.thirdAppConfig });
  });

  app.post('/api/applications', async (req, res) => {
    const body = req.body ?? {};
    const store = await ensureStoreLoaded();

    const driverName = sanitizeText(body.driverName, 80);
    const phone = sanitizeText(body.phone, 32);
    const licensePlate = sanitizeText(body.licensePlate, 32).toUpperCase();
    const fleetName = sanitizeText(body.fleetName, 80);
    const vehicleType = typeof body.vehicleType === 'string' ? body.vehicleType : '';
    const pddUid = sanitizeText(body.pddUid, 32).replace(/\D+/g, '');
    const emailOrPhoneConfirmed = body.emailOrPhoneConfirmed === true;
    const hkzmAppDownloadedConfirmed = body.hkzmAppDownloadedConfirmed === true;
    const thirdAppConfirmed = body.thirdAppConfirmed === true;

    if (!emailOrPhoneConfirmed) {
      res.status(400).json({ error: '請確認使用的電郵或電話號碼未曾註冊過拼多多商家版。' });
      return;
    }
    if (!pddUid || pddUid.length < 5) {
      res.status(400).json({ error: '請輸入正確的拼多多商家版純數字帳戶 UID。' });
      return;
    }
    if (!driverName || !phone || phone.replace(/\D+/g, '').length < 8 || !licensePlate || !fleetName) {
      res.status(400).json({ error: '請完整填寫司機姓名、聯絡電話、車牌號碼與車隊名字。' });
      return;
    }
    if (!VALID_VEHICLE_TYPES.has(vehicleType)) {
      res.status(400).json({ error: '車輛類型不正確。' });
      return;
    }
    if (store.secondAppConfig.enabled && !hkzmAppDownloadedConfirmed) {
      res.status(400).json({ error: `請確認已下載並安裝「${store.secondAppConfig.name}」。` });
      return;
    }
    const thirdAppRequired = isAppVisibleToDrivers(store.thirdAppConfig);
    if (thirdAppRequired && !thirdAppConfirmed) {
      res.status(400).json({ error: `請確認已下載並安裝「${store.thirdAppConfig.name}」。` });
      return;
    }

    const now = new Date().toISOString();
    const newApp: DriverApplication = {
      id: generateServerCaseId(store.applications),
      createdAt: now,
      updatedAt: now,
      driverName,
      phone,
      licensePlate,
      fleetName,
      vehicleType: vehicleType as DriverApplication['vehicleType'],
      emailOrPhoneConfirmed: true,
      pddUid,
      hkzmAppDownloadedConfirmed: store.secondAppConfig.enabled ? hkzmAppDownloadedConfirmed : false,
      thirdAppConfirmed: thirdAppRequired ? thirdAppConfirmed : false,
      status: 'pending_review',
      hkzmAccount: '',
      hkzmTempPassword: '',
      thirdAppAccount: '',
      thirdAppTempPassword: '',
      specialistNote: '',
    };

    store.applications.unshift(newApp);
    await persistStoreAtomic(store);

    res.status(201).json({ application: newApp });
  });

  // Exact-match lookup only so drivers can check their own case without enumerating others
  app.get('/api/applications/lookup', async (req, res) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q : '';
    const q = normalizeForMatch(rawQ);
    if (q.length < 4) {
      res.status(400).json({ error: '請輸入完整的案件編號、車牌號碼、聯絡電話或拼多多 UID。' });
      return;
    }

    const store = await ensureStoreLoaded();
    const matches = store.applications.filter((app) => {
      return (
        normalizeForMatch(app.id) === q ||
        normalizeForMatch(app.licensePlate) === q ||
        normalizeForMatch(app.phone) === q ||
        normalizeForMatch(app.pddUid) === q
      );
    });

    res.json({ applications: matches });
  });

  // ===== Admin Auth Endpoints =====

  app.get('/api/admin/status', async (req, res) => {
    const store = await ensureStoreLoaded();
    const source = getPasswordSource(store);
    const token = extractBearerToken(req);
    const authenticated = Boolean(token && verifySessionToken(token));
    res.json({
      configured: source !== 'none',
      source,
      authenticated,
    });
  });

  app.post('/api/admin/setup', async (req, res) => {
    const store = await ensureStoreLoaded();
    if (getEnvAdminPassword()) {
      res.status(409).json({ error: '系統已透過環境變數設定專員密碼，請直接登入。' });
      return;
    }
    if (store.claimedPasswordHash) {
      res.status(409).json({ error: '專員密碼已完成初始設定，請直接登入。' });
      return;
    }

    const { password } = req.body ?? {};
    if (typeof password !== 'string' || password.trim().length < MIN_PASSWORD_LENGTH) {
      res.status(400).json({ error: `請設定至少 ${MIN_PASSWORD_LENGTH} 個字元的專員密碼。` });
      return;
    }

    store.claimedPasswordHash = await hashPassword(password.trim());
    await persistStoreAtomic(store);

    const session = signSessionToken();
    res.status(201).json({
      token: session.token,
      expiresAt: session.expiresAt,
      source: 'claimed',
    });
  });

  app.post('/api/admin/login', async (req, res) => {
    const clientKey = getClientKey(req);
    const limit = checkRateLimit(clientKey);
    if (!limit.allowed) {
      res.status(429).json({
        error: `錯誤次數過多，請於約 ${limit.retryMinutes} 分鐘後再試。`,
      });
      return;
    }

    const store = await ensureStoreLoaded();
    const source = getPasswordSource(store);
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
    } else if (store.claimedPasswordHash) {
      ok = await verifyPasswordHash(password, store.claimedPasswordHash);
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

  app.get('/api/admin/session', requireAdminAuth, async (_req, res) => {
    const store = await ensureStoreLoaded();
    res.json({ ok: true, source: getPasswordSource(store) });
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
        error: '目前密碼由 .env / Settings > Secrets 的 ADMIN_PASSWORD 環境變數管理，請直接更新該設定。',
      });
      return;
    }

    const store = await ensureStoreLoaded();
    const { currentPassword, newPassword } = req.body ?? {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
      res.status(400).json({ error: '請完整輸入目前密碼與新密碼。' });
      return;
    }
    if (newPassword.trim().length < MIN_PASSWORD_LENGTH) {
      res.status(400).json({ error: `新密碼至少需要 ${MIN_PASSWORD_LENGTH} 個字元。` });
      return;
    }
    if (!store.claimedPasswordHash || !(await verifyPasswordHash(currentPassword, store.claimedPasswordHash))) {
      res.status(401).json({ error: '目前密碼不正確。' });
      return;
    }

    store.claimedPasswordHash = await hashPassword(newPassword.trim());
    await persistStoreAtomic(store);

    const oldToken = extractBearerToken(req);
    if (oldToken) revokedTokens.add(oldToken);
    const nextSession = signSessionToken();
    res.json({
      token: nextSession.token,
      expiresAt: nextSession.expiresAt,
    });
  });

  // ===== Protected Admin Data Endpoints =====

  app.get('/api/admin/applications', requireAdminAuth, async (_req, res) => {
    const store = await ensureStoreLoaded();
    res.json({ applications: store.applications });
  });

  app.patch('/api/admin/applications/:id', requireAdminAuth, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const store = await ensureStoreLoaded();
    const idx = store.applications.findIndex((a) => a.id === id);
    if (idx === -1) {
      res.status(404).json({ error: '找不到指定的司機案件。' });
      return;
    }

    const body = req.body ?? {};
    const status = typeof body.status === 'string' ? body.status : store.applications[idx].status;
    if (!VALID_STATUSES.has(status)) {
      res.status(400).json({ error: '案件狀態值不正確。' });
      return;
    }

    const updated: DriverApplication = {
      ...store.applications[idx],
      status: status as DriverApplication['status'],
      hkzmAccount: sanitizeText(body.hkzmAccount, 100),
      hkzmTempPassword: sanitizeText(body.hkzmTempPassword, 150),
      thirdAppAccount: sanitizeText(body.thirdAppAccount, 100),
      thirdAppTempPassword: sanitizeText(body.thirdAppTempPassword, 150),
      specialistNote: sanitizeText(body.specialistNote, 500),
      updatedAt: new Date().toISOString(),
    };

    store.applications[idx] = updated;
    await persistStoreAtomic(store);

    res.json({ application: updated });
  });

  app.delete('/api/admin/applications/:id', requireAdminAuth, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const store = await ensureStoreLoaded();
    const prevLen = store.applications.length;
    store.applications = store.applications.filter((a) => a.id !== id);
    if (store.applications.length === prevLen) {
      res.status(404).json({ error: '找不到指定的司機案件。' });
      return;
    }
    await persistStoreAtomic(store);
    res.json({ ok: true });
  });

  app.post('/api/admin/applications/seed-demo', requireAdminAuth, async (_req, res) => {
    const store = await ensureStoreLoaded();
    const existingIds = new Set(store.applications.map((a) => a.id));
    const demos = createDemoApplications().filter((d) => !existingIds.has(d.id));
    store.applications = [...demos, ...store.applications];
    await persistStoreAtomic(store);
    res.json({ applications: store.applications });
  });

  app.put('/api/admin/config/second-app', requireAdminAuth, async (req, res) => {
    const body = req.body ?? {};
    const downloadUrl = sanitizeText(body.downloadUrl, 500);
    if (!isSafeHttpUrl(downloadUrl)) {
      res.status(400).json({ error: '下載連結必須是 http:// 或 https:// 開頭的合法網址。' });
      return;
    }

    const store = await ensureStoreLoaded();
    const updated: ManagedAppConfig = {
      enabled: body.enabled === true,
      name: sanitizeText(body.name, 80) || '港珠澳快運 App',
      downloadHint: sanitizeText(body.downloadHint, 500),
      downloadUrl,
      reminder:
        sanitizeText(body.reminder, 200) ||
        '我已下載並安裝「港珠澳快運 App」，等待專員開通後提供帳號',
    };

    store.secondAppConfig = updated;
    await persistStoreAtomic(store);
    res.json({ secondAppConfig: updated });
  });

  app.put('/api/admin/config/third-app', requireAdminAuth, async (req, res) => {
    const body = req.body ?? {};
    const downloadUrl = sanitizeText(body.downloadUrl, 500);
    if (!isSafeHttpUrl(downloadUrl)) {
      res.status(400).json({ error: '下載連結必須是 http:// 或 https:// 開頭的合法網址。' });
      return;
    }

    const store = await ensureStoreLoaded();
    const updated: ManagedAppConfig = {
      enabled: body.enabled === true,
      visibleToDrivers: body.visibleToDrivers !== false,
      name: sanitizeText(body.name, 80) || '第 3 個指定 App',
      downloadHint: sanitizeText(body.downloadHint, 500),
      downloadUrl,
      reminder:
        sanitizeText(body.reminder, 200) ||
        '我已下載並安裝此 App，了解需由忠迅物流有限公司開通帳戶後提供登入資料。',
    };

    store.thirdAppConfig = updated;
    await persistStoreAtomic(store);
    res.json({ thirdAppConfig: updated });
  });

  // ===== Static Assets / Vite =====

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
    console.log(`Server listening on http://localhost:${PORT} (data dir: ${DATA_DIR})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
