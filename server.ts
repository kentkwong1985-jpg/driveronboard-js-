import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import fsp from 'fs/promises';
import nodemailer from 'nodemailer';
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
const ID_PHOTOS_DIR = path.resolve(DATA_DIR, 'id_photos');
const BANK_CARD_PHOTOS_DIR = path.resolve(DATA_DIR, 'bank_card_photos');
if (
  !DB_FILE_PATH.startsWith(DATA_DIR + path.sep) ||
  !ID_PHOTOS_DIR.startsWith(DATA_DIR + path.sep) ||
  !BANK_CARD_PHOTOS_DIR.startsWith(DATA_DIR + path.sep)
) {
  throw new Error('Invalid DATA_DIR path configuration.');
}

const MAX_ID_PHOTO_BYTES = 1024 * 1024; // 1 MB exact server limit
const VALID_VEHICLE_TYPES = new Set(['Van', '5.5噸', '9噸']);
const VALID_STATUSES = new Set(['pending_review', 'uid_issue', 'ready_to_provision', 'completed']);
const VALID_AFFILIATION_TYPES = new Set(['personal', 'company', 'fleet']);
const VALID_SETTLEMENT_METHODS = new Set(['cheque', 'bank_transfer', 'fleet_managed']);
const MAX_NOTIFY_RECIPIENTS = 20;
const VALID_HK_DISTRICTS = new Set([
  '中西區',
  '灣仔區',
  '東區',
  '南區',
  '油尖旺區',
  '深水埗區',
  '九龍城區',
  '黃大仙區',
  '觀塘區',
  '葵青區',
  '荃灣區',
  '屯門區',
  '元朗區',
  '北區',
  '大埔區',
  '沙田區',
  '西貢區',
  '離島區',
]);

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
  secondaryPhone?: string;
  licensePlate: string;
  affiliationType?: 'personal' | 'company' | 'fleet';
  fleetName: string;
  settlementMethod?: 'cheque' | 'bank_transfer' | 'fleet_managed';
  bankName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  bankCardPhotoFileName?: string;
  idNumber?: string;
  idPhotoFileName?: string;
  familiarDistricts?: string[];
  assignedDistricts?: string[];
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

interface EmailNotificationConfig {
  enabled: boolean;
  recipients: string[];
}

interface ServerStore {
  applications: DriverApplication[];
  secondAppConfig: ManagedAppConfig;
  thirdAppConfig: ManagedAppConfig;
  emailNotificationConfig: EmailNotificationConfig;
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
    const rawEnvEmails = parseAndValidateEmailList(process.env.NOTIFY_EMAILS || '').valid;
    const defaultEmailConfig: EmailNotificationConfig = {
      enabled: rawEnvEmails.length > 0,
      recipients: rawEnvEmails,
    };

    const parsedEmailCfg = parsed.emailNotificationConfig;
    const emailNotificationConfig: EmailNotificationConfig =
      parsedEmailCfg && typeof parsedEmailCfg === 'object'
        ? {
            enabled: parsedEmailCfg.enabled === true,
            recipients: parseAndValidateEmailList(
              Array.isArray(parsedEmailCfg.recipients) ? parsedEmailCfg.recipients : []
            ).valid,
          }
        : defaultEmailConfig;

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
      emailNotificationConfig,
      claimedPasswordHash: typeof parsed.claimedPasswordHash === 'string' ? parsed.claimedPasswordHash : null,
    };
  } catch {
    const rawEnvEmails = parseAndValidateEmailList(process.env.NOTIFY_EMAILS || '').valid;
    storeCache = {
      applications: [],
      secondAppConfig: { ...DEFAULT_SECOND_APP_CONFIG },
      thirdAppConfig: { ...DEFAULT_THIRD_APP_CONFIG },
      emailNotificationConfig: {
        enabled: rawEnvEmails.length > 0,
        recipients: rawEnvEmails,
      },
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

function sanitizeDistrictList(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (VALID_HK_DISTRICTS.has(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

function normalizeForMatch(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '');
}

const AFFILIATION_TEXT: Record<'personal' | 'company' | 'fleet', string> = {
  personal: '個人',
  company: '公司車',
  fleet: '車隊',
};

const SETTLEMENT_TEXT: Record<'cheque' | 'bank_transfer' | 'fleet_managed', string> = {
  cheque: '現金票',
  bank_transfer: '銀行過帳',
  fleet_managed: '由車隊統一結算',
};

const EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

function parseAndValidateEmailList(input: unknown): { valid: string[]; invalid: string[] } {
  const parts: string[] = [];
  if (typeof input === 'string') {
    for (const part of input.split(/[,;\n\r\s]+/)) {
      const trimmed = part.trim();
      if (trimmed) parts.push(trimmed);
    }
  } else if (Array.isArray(input)) {
    for (const item of input) {
      if (typeof item !== 'string') continue;
      for (const part of item.split(/[,;\n\r\s]+/)) {
        const trimmed = part.trim();
        if (trimmed) parts.push(trimmed);
      }
    }
  }

  const seen = new Set<string>();
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const raw of parts) {
    const email = raw.toLowerCase();
    if (/[\r\n]/.test(email) || email.length > 254 || !EMAIL_REGEX.test(email)) {
      invalid.push(raw);
      continue;
    }
    if (!seen.has(email) && valid.length < MAX_NOTIFY_RECIPIENTS) {
      seen.add(email);
      valid.push(email);
    }
  }
  return { valid, invalid };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getSmtpConfig() {
  const host = process.env.SMTP_HOST?.trim() || '';
  const port = Number(process.env.SMTP_PORT) || 465;
  const secureEnv = process.env.SMTP_SECURE?.trim().toLowerCase();
  const secure = secureEnv ? secureEnv === 'true' || secureEnv === '1' : port === 465;
  const user = process.env.SMTP_USER?.trim() || '';
  const pass = process.env.SMTP_PASS || '';
  const from = process.env.SMTP_FROM?.trim() || user;
  const configured = Boolean(host && from && (!user || pass));
  return { host, port, secure, user, pass, from, configured };
}

async function sendSmtpMail(options: {
  to: string[];
  subject: string;
  text: string;
  html: string;
}): Promise<void> {
  const smtp = getSmtpConfig();
  if (!smtp.configured) {
    throw new Error('伺服器尚未設定 SMTP 郵件參數。');
  }
  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    ...(smtp.user ? { auth: { user: smtp.user, pass: smtp.pass } } : {}),
  });
  await transporter.sendMail({
    from: smtp.from,
    to: options.to.join(', '),
    subject: options.subject,
    text: options.text,
    html: options.html,
  });
}

async function notifyNewApplicationByEmail(
  app: DriverApplication,
  config: EmailNotificationConfig
): Promise<void> {
  if (!config.enabled || config.recipients.length === 0) return;
  if (!getSmtpConfig().configured) return;

  const affiliation = app.affiliationType ?? 'personal';
  const affiliationDisplay =
    affiliation === 'fleet' && app.fleetName
      ? `${AFFILIATION_TEXT.fleet}（${app.fleetName}）`
      : AFFILIATION_TEXT[affiliation];
  const settlementDisplay = app.settlementMethod ? SETTLEMENT_TEXT[app.settlementMethod] : '未指定';
  const maskedId = maskIdNumber(app.idNumber) || '未填寫';
  const maskedBank = maskBankNumber(app.bankAccountNumber);
  const districts =
    app.familiarDistricts && app.familiarDistricts.length > 0
      ? app.familiarDistricts.join('、')
      : '未填寫';

  const rows: [string, string][] = [
    ['案件編號', app.id],
    ['司機姓名', app.driverName],
    ['主要聯絡號碼', app.phone],
    ...(app.secondaryPhone ? [['副聯絡號碼', app.secondaryPhone] as [string, string]] : []),
    ['車牌號碼', app.licensePlate],
    ['所屬類別', affiliationDisplay],
    ['車輛類型', app.vehicleType],
    ['服務費結算方式', settlementDisplay],
    ...(app.settlementMethod === 'bank_transfer'
      ? [
          ['銀行名稱', app.bankName || '—'] as [string, string],
          ['戶口名稱', app.bankAccountName || '—'] as [string, string],
          ['戶口號碼（遮罩）', maskedBank || '—'] as [string, string],
          ['銀行咭相片', app.bankCardPhotoFileName ? '已上傳（請登入後台檢視）' : '未上傳'] as [
            string,
            string,
          ],
        ]
      : []),
    ['熟悉的行政區', districts],
    ['身份證號碼（遮罩）', maskedId],
    ['身份證相片', app.idPhotoFileName ? '已上傳（請登入後台檢視）' : '未上傳'],
    ['拼多多商家版 UID', app.pddUid],
    ['提交時間', app.createdAt],
  ];

  const subject = `【忠迅物流】新司機入職登記：${app.driverName}（${app.licensePlate} / ${app.id}）`;
  const text = [
    '忠迅物流有限公司｜新司機入職通知',
    '',
    ...rows.map(([label, value]) => `${label}：${value}`),
    '',
    '為保障私隱，身份證相片、銀行咭相片與完整號碼不會於電郵內附上，請登入專員後台審核及檢視。',
  ].join('\n');

  const htmlRows = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#475569;font-size:13px;white-space:nowrap;">${escapeHtml(label)}</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:13px;font-weight:600;">${escapeHtml(value)}</td></tr>`
    )
    .join('');

  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:600px;margin:0 auto;color:#0f172a;">
    <h2 style="margin:0 0 12px;color:#0f2d59;font-size:18px;">忠迅物流有限公司｜新司機入職登記通知</h2>
    <p style="margin:0 0 16px;font-size:13px;color:#475569;">系統已收到一筆新的司機入職登記，摘要如下：</p>
    <table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">${htmlRows}</table>
    <p style="margin:16px 0 0;font-size:12px;color:#64748b;">為保障司機個人資料，電郵已遮罩證件與銀行號碼且不包含相片附件，請登入專員後台檢視完整資料並開通帳戶。</p>
  </div>`;

  await sendSmtpMail({ to: config.recipients, subject, text, html });
}

function maskIdNumber(idNumber?: string): string {
  const clean = (idNumber ?? '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return '****';
  return `${clean.slice(0, 3)}${'*'.repeat(Math.max(2, clean.length - 5))}${clean.slice(-2)}`;
}

function maskBankNumber(accountNumber?: string): string {
  const clean = (accountNumber ?? '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return '****';
  return `****${clean.slice(-4)}`;
}

function sanitizePublicApplication(app: DriverApplication) {
  const { idPhotoFileName, bankCardPhotoFileName, ...rest } = app;
  return {
    ...rest,
    idNumber: maskIdNumber(app.idNumber),
    bankAccountNumber: maskBankNumber(app.bankAccountNumber),
    hasIdPhoto: Boolean(idPhotoFileName),
    hasBankCardPhoto: Boolean(bankCardPhotoFileName),
  };
}

function sanitizeAdminApplication(app: DriverApplication) {
  const { idPhotoFileName, bankCardPhotoFileName, ...rest } = app;
  return {
    ...rest,
    hasIdPhoto: Boolean(idPhotoFileName),
    hasBankCardPhoto: Boolean(bankCardPhotoFileName),
  };
}

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

function validateAndDecodeIdPhoto(dataUrl: unknown): { buffer: Buffer; ext: 'jpg' | 'png' | 'webp' } | null {
  if (typeof dataUrl !== 'string') return null;
  const match = dataUrl.trim().match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;

  const declaredMime = match[1];
  const base64Body = match[2].replace(/\s+/g, '');
  let buffer: Buffer;
  try {
    buffer = Buffer.from(base64Body, 'base64');
  } catch {
    return null;
  }

  if (buffer.length === 0 || buffer.length > MAX_ID_PHOTO_BYTES) return null;

  const isJpeg =
    buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (declaredMime === 'image/jpeg' && isJpeg) return { buffer, ext: 'jpg' };
  if (declaredMime === 'image/png' && isPng) return { buffer, ext: 'png' };
  if (declaredMime === 'image/webp' && isWebp) return { buffer, ext: 'webp' };
  return null;
}

async function savePrivatePhotoFile(
  dir: string,
  buffer: Buffer,
  ext: 'jpg' | 'png' | 'webp'
): Promise<string> {
  await fsp.mkdir(dir, { recursive: true });
  const fileName = `${crypto.randomUUID()}.${ext}`;
  const targetPath = path.resolve(dir, fileName);
  if (!targetPath.startsWith(dir + path.sep)) {
    throw new Error('Invalid private photo path.');
  }
  await fsp.writeFile(targetPath, buffer, { mode: 0o600 });
  return fileName;
}

async function deletePrivatePhotoFile(dir: string, fileName?: string): Promise<void> {
  if (!fileName || path.basename(fileName) !== fileName) return;
  const targetPath = path.resolve(dir, fileName);
  if (!targetPath.startsWith(dir + path.sep)) return;
  try {
    await fsp.unlink(targetPath);
  } catch {
    // ignore missing file
  }
}

async function sendPrivatePhoto(
  res: Response,
  dir: string,
  fileName: string | undefined,
  notFoundMessage: string
): Promise<void> {
  if (!fileName || path.basename(fileName) !== fileName) {
    res.status(404).json({ error: notFoundMessage });
    return;
  }
  const photoPath = path.resolve(dir, fileName);
  if (!photoPath.startsWith(dir + path.sep)) {
    res.status(400).json({ error: '檔案路徑不合法。' });
    return;
  }
  const ext = path.extname(fileName).slice(1).toLowerCase();
  const mimeType = IMAGE_MIME_BY_EXT[ext] || 'application/octet-stream';
  try {
    const data = await fsp.readFile(photoPath);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(data);
  } catch {
    res.status(404).json({ error: notFoundMessage });
  }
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
  app.use(express.json({ limit: '4mb' }));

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
    const secondaryPhone = sanitizeText(body.secondaryPhone, 32);
    const licensePlate = sanitizeText(body.licensePlate, 32).toUpperCase();
    const affiliationTypeRaw = typeof body.affiliationType === 'string' ? body.affiliationType : 'personal';
    const affiliationType = VALID_AFFILIATION_TYPES.has(affiliationTypeRaw)
      ? (affiliationTypeRaw as 'personal' | 'company' | 'fleet')
      : 'personal';
    const rawFleetName = sanitizeText(body.fleetName, 80);
    const fleetName =
      affiliationType === 'personal'
        ? '個人'
        : affiliationType === 'company'
          ? '公司車'
          : rawFleetName;

    const settlementRaw =
      typeof body.settlementMethod === 'string'
        ? body.settlementMethod
        : affiliationType === 'fleet'
          ? 'fleet_managed'
          : '';
    const settlementMethod =
      affiliationType === 'fleet'
        ? 'fleet_managed'
        : VALID_SETTLEMENT_METHODS.has(settlementRaw) && settlementRaw !== 'fleet_managed'
          ? (settlementRaw as 'cheque' | 'bank_transfer')
          : null;

    const isBankTransfer = affiliationType !== 'fleet' && settlementMethod === 'bank_transfer';
    const bankName = isBankTransfer ? sanitizeText(body.bankName, 80) : '';
    const bankAccountName = isBankTransfer ? sanitizeText(body.bankAccountName, 100) : '';
    const bankAccountNumber = isBankTransfer ? sanitizeText(body.bankAccountNumber, 64) : '';

    const idNumber = sanitizeText(body.idNumber, 32).toUpperCase();
    const familiarDistricts = sanitizeDistrictList(body.familiarDistricts);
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
    if (!driverName || !phone || phone.replace(/\D+/g, '').length < 8 || !licensePlate) {
      res.status(400).json({ error: '請完整填寫司機姓名、主要聯絡號碼與車牌號碼。' });
      return;
    }
    if (secondaryPhone && secondaryPhone.replace(/\D+/g, '').length < 8) {
      res.status(400).json({ error: '副聯絡號碼格式不正確，若不填寫請留空。' });
      return;
    }
    if (affiliationType === 'fleet' && !fleetName) {
      res.status(400).json({ error: '選擇「車隊」時請輸入所屬車隊名稱。' });
      return;
    }
    if (!settlementMethod) {
      res.status(400).json({ error: '請選擇服務費結算方式（現金票或銀行過帳）。' });
      return;
    }
    if (
      settlementMethod === 'bank_transfer' &&
      (!bankName || !bankAccountName || !bankAccountNumber)
    ) {
      res.status(400).json({ error: '選擇銀行過帳時，請完整填寫銀行名稱、戶口名稱與戶口號碼。' });
      return;
    }
    if (!idNumber || idNumber.replace(/[^A-Z0-9]/g, '').length < 6) {
      res.status(400).json({ error: '請輸入有效的身份證號碼。' });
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

    let decodedBankCardPhoto: { buffer: Buffer; ext: 'jpg' | 'png' | 'webp' } | null = null;
    if (isBankTransfer) {
      decodedBankCardPhoto = validateAndDecodeIdPhoto(body.bankCardPhotoDataUrl);
      if (!decodedBankCardPhoto) {
        res.status(400).json({
          error: '選擇銀行過帳時，請上傳有效的銀行咭相片（JPG、PNG 或 WebP），檔案大小必須在 1 MB 以內。',
        });
        return;
      }
    }

    const decodedPhoto = validateAndDecodeIdPhoto(body.idPhotoDataUrl);
    if (!decodedPhoto) {
      res.status(400).json({
        error: '請上傳有效的身份證相片（JPG、PNG 或 WebP），檔案大小必須在 1 MB 以內。',
      });
      return;
    }

    const savedPhotoFileName = await savePrivatePhotoFile(
      ID_PHOTOS_DIR,
      decodedPhoto.buffer,
      decodedPhoto.ext
    );
    let savedBankCardFileName: string | undefined;
    if (decodedBankCardPhoto) {
      try {
        savedBankCardFileName = await savePrivatePhotoFile(
          BANK_CARD_PHOTOS_DIR,
          decodedBankCardPhoto.buffer,
          decodedBankCardPhoto.ext
        );
      } catch (err) {
        await deletePrivatePhotoFile(ID_PHOTOS_DIR, savedPhotoFileName);
        throw err;
      }
    }

    const now = new Date().toISOString();
    const newApp: DriverApplication = {
      id: generateServerCaseId(store.applications),
      createdAt: now,
      updatedAt: now,
      driverName,
      phone,
      secondaryPhone,
      licensePlate,
      affiliationType,
      fleetName,
      settlementMethod,
      bankName,
      bankAccountName,
      bankAccountNumber,
      ...(savedBankCardFileName ? { bankCardPhotoFileName: savedBankCardFileName } : {}),
      idNumber,
      idPhotoFileName: savedPhotoFileName,
      familiarDistricts,
      assignedDistricts: [],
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

    try {
      store.applications.unshift(newApp);
      await persistStoreAtomic(store);
    } catch (err) {
      await deletePrivatePhotoFile(ID_PHOTOS_DIR, savedPhotoFileName);
      await deletePrivatePhotoFile(BANK_CARD_PHOTOS_DIR, savedBankCardFileName);
      throw err;
    }

    // Fire-and-forget email notification so SMTP delays/misconfig never break driver submission
    void notifyNewApplicationByEmail(newApp, store.emailNotificationConfig).catch((err) => {
      console.error('Failed to send new application email notification:', err instanceof Error ? err.message : err);
    });

    res.status(201).json({ application: sanitizePublicApplication(newApp) });
  });

  // Exact-match lookup only so drivers can check their own case without enumerating others
  app.get('/api/applications/lookup', async (req, res) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q : '';
    const q = normalizeForMatch(rawQ);
    if (q.length < 4) {
      res.status(400).json({ error: '請輸入完整的案件編號、車牌號碼、主要／副聯絡號碼或拼多多 UID。' });
      return;
    }

    const store = await ensureStoreLoaded();
    const matches = store.applications
      .filter((app) => {
        return (
          normalizeForMatch(app.id) === q ||
          normalizeForMatch(app.licensePlate) === q ||
          normalizeForMatch(app.phone) === q ||
          (app.secondaryPhone ? normalizeForMatch(app.secondaryPhone) === q : false) ||
          normalizeForMatch(app.pddUid) === q
        );
      })
      .map(sanitizePublicApplication);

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
    res.json({ applications: store.applications.map(sanitizeAdminApplication) });
  });

  app.get('/api/admin/applications/:id/id-photo', requireAdminAuth, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const store = await ensureStoreLoaded();
    const found = store.applications.find((a) => a.id === id);
    await sendPrivatePhoto(
      res,
      ID_PHOTOS_DIR,
      found?.idPhotoFileName,
      '找不到此案件的身份證相片。'
    );
  });

  app.get('/api/admin/applications/:id/bank-card-photo', requireAdminAuth, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const store = await ensureStoreLoaded();
    const found = store.applications.find((a) => a.id === id);
    await sendPrivatePhoto(
      res,
      BANK_CARD_PHOTOS_DIR,
      found?.bankCardPhotoFileName,
      '找不到此案件的銀行咭相片。'
    );
  });

  app.put('/api/admin/applications/:id/profile', requireAdminAuth, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const store = await ensureStoreLoaded();
    const idx = store.applications.findIndex((a) => a.id === id);
    if (idx === -1) {
      res.status(404).json({ error: '找不到指定的司機案件。' });
      return;
    }

    const existing = store.applications[idx];
    const body = req.body ?? {};

    const driverName = sanitizeText(body.driverName, 80);
    const phone = sanitizeText(body.phone, 32);
    const secondaryPhone = sanitizeText(body.secondaryPhone, 32);
    const licensePlate = sanitizeText(body.licensePlate, 32).toUpperCase();
    const affiliationTypeRaw =
      typeof body.affiliationType === 'string'
        ? body.affiliationType
        : existing.affiliationType ??
          (existing.fleetName === '個人'
            ? 'personal'
            : existing.fleetName === '公司車'
              ? 'company'
              : 'fleet');
    const affiliationType = VALID_AFFILIATION_TYPES.has(affiliationTypeRaw)
      ? (affiliationTypeRaw as 'personal' | 'company' | 'fleet')
      : 'personal';
    const rawFleetName = sanitizeText(body.fleetName, 80);
    const fleetName =
      affiliationType === 'personal'
        ? '個人'
        : affiliationType === 'company'
          ? '公司車'
          : rawFleetName;

    const settlementRaw =
      typeof body.settlementMethod === 'string'
        ? body.settlementMethod
        : affiliationType === 'fleet'
          ? 'fleet_managed'
          : '';
    const settlementMethod =
      affiliationType === 'fleet'
        ? 'fleet_managed'
        : VALID_SETTLEMENT_METHODS.has(settlementRaw) && settlementRaw !== 'fleet_managed'
          ? (settlementRaw as 'cheque' | 'bank_transfer')
          : null;

    const isBankTransfer = affiliationType !== 'fleet' && settlementMethod === 'bank_transfer';
    const bankName = isBankTransfer ? sanitizeText(body.bankName, 80) : '';
    const bankAccountName = isBankTransfer ? sanitizeText(body.bankAccountName, 100) : '';
    const bankAccountNumber = isBankTransfer ? sanitizeText(body.bankAccountNumber, 64) : '';

    const idNumber = sanitizeText(body.idNumber, 32).toUpperCase();
    const familiarDistricts = Array.isArray(body.familiarDistricts)
      ? sanitizeDistrictList(body.familiarDistricts)
      : existing.familiarDistricts ?? [];
    const vehicleType = typeof body.vehicleType === 'string' ? body.vehicleType : '';
    const pddUid = sanitizeText(body.pddUid, 32).replace(/\D+/g, '');
    const emailOrPhoneConfirmed =
      typeof body.emailOrPhoneConfirmed === 'boolean'
        ? body.emailOrPhoneConfirmed
        : existing.emailOrPhoneConfirmed;
    const hkzmAppDownloadedConfirmed =
      typeof body.hkzmAppDownloadedConfirmed === 'boolean'
        ? body.hkzmAppDownloadedConfirmed
        : existing.hkzmAppDownloadedConfirmed;
    const thirdAppConfirmed =
      typeof body.thirdAppConfirmed === 'boolean'
        ? body.thirdAppConfirmed
        : existing.thirdAppConfirmed;

    if (!driverName || !phone || phone.replace(/\D+/g, '').length < 8 || !licensePlate) {
      res.status(400).json({ error: '請完整填寫司機姓名、主要聯絡號碼與車牌號碼。' });
      return;
    }
    if (secondaryPhone && secondaryPhone.replace(/\D+/g, '').length < 8) {
      res.status(400).json({ error: '副聯絡號碼格式不正確，若不填寫請留空。' });
      return;
    }
    if (affiliationType === 'fleet' && !fleetName) {
      res.status(400).json({ error: '選擇「車隊」時請輸入所屬車隊名稱。' });
      return;
    }
    if (!settlementMethod) {
      res.status(400).json({ error: '請選擇服務費結算方式（現金票或銀行過帳）。' });
      return;
    }
    if (isBankTransfer && (!bankName || !bankAccountName || !bankAccountNumber)) {
      res.status(400).json({ error: '選擇銀行過帳時，請完整填寫銀行名稱、戶口名稱與戶口號碼。' });
      return;
    }
    if (idNumber && idNumber.replace(/[^A-Z0-9]/g, '').length < 6) {
      res.status(400).json({ error: '身份證號碼格式不正確。' });
      return;
    }
    if (!VALID_VEHICLE_TYPES.has(vehicleType)) {
      res.status(400).json({ error: '車輛類型不正確。' });
      return;
    }
    if (!pddUid || pddUid.length < 5) {
      res.status(400).json({ error: '請輸入正確的拼多多商家版純數字帳戶 UID。' });
      return;
    }

    let nextIdPhotoFileName = existing.idPhotoFileName;
    let newlySavedIdPhoto: string | undefined;
    let obsoleteIdPhoto: string | undefined;
    if (typeof body.idPhotoDataUrl === 'string' && body.idPhotoDataUrl.trim()) {
      const decoded = validateAndDecodeIdPhoto(body.idPhotoDataUrl);
      if (!decoded) {
        res.status(400).json({
          error: '身份證相片必須為有效的 JPG、PNG 或 WebP，檔案大小在 1 MB 以內。',
        });
        return;
      }
      newlySavedIdPhoto = await savePrivatePhotoFile(ID_PHOTOS_DIR, decoded.buffer, decoded.ext);
      obsoleteIdPhoto = existing.idPhotoFileName;
      nextIdPhotoFileName = newlySavedIdPhoto;
    } else if (body.removeIdPhoto === true) {
      obsoleteIdPhoto = existing.idPhotoFileName;
      nextIdPhotoFileName = undefined;
    }

    let nextBankCardPhotoFileName = existing.bankCardPhotoFileName;
    let newlySavedBankCardPhoto: string | undefined;
    let obsoleteBankCardPhoto: string | undefined;
    if (!isBankTransfer) {
      if (existing.bankCardPhotoFileName) {
        obsoleteBankCardPhoto = existing.bankCardPhotoFileName;
      }
      nextBankCardPhotoFileName = undefined;
    } else if (typeof body.bankCardPhotoDataUrl === 'string' && body.bankCardPhotoDataUrl.trim()) {
      const decoded = validateAndDecodeIdPhoto(body.bankCardPhotoDataUrl);
      if (!decoded) {
        if (newlySavedIdPhoto) {
          await deletePrivatePhotoFile(ID_PHOTOS_DIR, newlySavedIdPhoto);
        }
        res.status(400).json({
          error: '銀行咭相片必須為有效的 JPG、PNG 或 WebP，檔案大小在 1 MB 以內。',
        });
        return;
      }
      newlySavedBankCardPhoto = await savePrivatePhotoFile(
        BANK_CARD_PHOTOS_DIR,
        decoded.buffer,
        decoded.ext
      );
      obsoleteBankCardPhoto = existing.bankCardPhotoFileName;
      nextBankCardPhotoFileName = newlySavedBankCardPhoto;
    } else if (body.removeBankCardPhoto === true) {
      obsoleteBankCardPhoto = existing.bankCardPhotoFileName;
      nextBankCardPhotoFileName = undefined;
    }

    const updated: DriverApplication = {
      ...existing,
      driverName,
      phone,
      secondaryPhone,
      licensePlate,
      affiliationType,
      fleetName,
      settlementMethod,
      bankName,
      bankAccountName,
      bankAccountNumber,
      bankCardPhotoFileName: nextBankCardPhotoFileName,
      idNumber,
      idPhotoFileName: nextIdPhotoFileName,
      familiarDistricts,
      vehicleType: vehicleType as DriverApplication['vehicleType'],
      emailOrPhoneConfirmed,
      pddUid,
      hkzmAppDownloadedConfirmed,
      thirdAppConfirmed,
      updatedAt: new Date().toISOString(),
    };

    try {
      store.applications[idx] = updated;
      await persistStoreAtomic(store);
    } catch (err) {
      store.applications[idx] = existing;
      if (newlySavedIdPhoto) {
        await deletePrivatePhotoFile(ID_PHOTOS_DIR, newlySavedIdPhoto);
      }
      if (newlySavedBankCardPhoto) {
        await deletePrivatePhotoFile(BANK_CARD_PHOTOS_DIR, newlySavedBankCardPhoto);
      }
      throw err;
    }

    if (obsoleteIdPhoto) {
      await deletePrivatePhotoFile(ID_PHOTOS_DIR, obsoleteIdPhoto);
    }
    if (obsoleteBankCardPhoto) {
      await deletePrivatePhotoFile(BANK_CARD_PHOTOS_DIR, obsoleteBankCardPhoto);
    }

    res.json({ application: sanitizeAdminApplication(updated) });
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

    const assignedDistricts = Array.isArray(body.assignedDistricts)
      ? sanitizeDistrictList(body.assignedDistricts)
      : store.applications[idx].assignedDistricts ?? [];

    const updated: DriverApplication = {
      ...store.applications[idx],
      status: status as DriverApplication['status'],
      assignedDistricts,
      hkzmAccount: sanitizeText(body.hkzmAccount, 100),
      hkzmTempPassword: sanitizeText(body.hkzmTempPassword, 150),
      thirdAppAccount: sanitizeText(body.thirdAppAccount, 100),
      thirdAppTempPassword: sanitizeText(body.thirdAppTempPassword, 150),
      specialistNote: sanitizeText(body.specialistNote, 500),
      updatedAt: new Date().toISOString(),
    };

    store.applications[idx] = updated;
    await persistStoreAtomic(store);

    res.json({ application: sanitizeAdminApplication(updated) });
  });

  app.delete('/api/admin/applications/:id', requireAdminAuth, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const store = await ensureStoreLoaded();
    const target = store.applications.find((a) => a.id === id);
    if (!target) {
      res.status(404).json({ error: '找不到指定的司機案件。' });
      return;
    }
    store.applications = store.applications.filter((a) => a.id !== id);
    await persistStoreAtomic(store);
    await deletePrivatePhotoFile(ID_PHOTOS_DIR, target.idPhotoFileName);
    await deletePrivatePhotoFile(BANK_CARD_PHOTOS_DIR, target.bankCardPhotoFileName);
    res.json({ ok: true });
  });

  app.post('/api/admin/applications/seed-demo', requireAdminAuth, async (_req, res) => {
    const store = await ensureStoreLoaded();
    const existingIds = new Set(store.applications.map((a) => a.id));
    const demos = createDemoApplications().filter((d) => !existingIds.has(d.id));
    store.applications = [...demos, ...store.applications];
    await persistStoreAtomic(store);
    res.json({ applications: store.applications.map(sanitizeAdminApplication) });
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

  app.get('/api/admin/config/email-notifications', requireAdminAuth, async (_req, res) => {
    const store = await ensureStoreLoaded();
    const smtp = getSmtpConfig();
    res.json({
      emailNotificationConfig: store.emailNotificationConfig,
      smtpConfigured: smtp.configured,
      fromAddress: smtp.from,
    });
  });

  app.put('/api/admin/config/email-notifications', requireAdminAuth, async (req, res) => {
    const body = req.body ?? {};
    const { valid, invalid } = parseAndValidateEmailList(body.recipients);
    if (invalid.length > 0) {
      res.status(400).json({ error: `以下電郵格式不正確：${invalid.slice(0, 5).join(', ')}` });
      return;
    }
    const enabled = body.enabled === true;
    if (enabled && valid.length === 0) {
      res.status(400).json({ error: '啟用電郵通知時，請至少輸入一個有效的收件電郵地址。' });
      return;
    }

    const store = await ensureStoreLoaded();
    store.emailNotificationConfig = {
      enabled,
      recipients: valid,
    };
    await persistStoreAtomic(store);
    const smtp = getSmtpConfig();
    res.json({
      emailNotificationConfig: store.emailNotificationConfig,
      smtpConfigured: smtp.configured,
      fromAddress: smtp.from,
    });
  });

  app.post('/api/admin/config/email-notifications/test', requireAdminAuth, async (req, res) => {
    const smtp = getSmtpConfig();
    if (!smtp.configured) {
      res.status(400).json({
        error: '伺服器尚未設定 SMTP 郵件參數（請在 .env 設定 SMTP_HOST、SMTP_PORT、SMTP_USER、SMTP_PASS 後重啟服務）。',
      });
      return;
    }

    const store = await ensureStoreLoaded();
    const rawRecipients =
      req.body && req.body.recipients !== undefined
        ? req.body.recipients
        : store.emailNotificationConfig.recipients;
    const { valid, invalid } = parseAndValidateEmailList(rawRecipients);
    if (invalid.length > 0) {
      res.status(400).json({ error: `以下電郵格式不正確：${invalid.slice(0, 5).join(', ')}` });
      return;
    }
    if (valid.length === 0) {
      res.status(400).json({ error: '請先填寫至少一個有效的收件電郵地址。' });
      return;
    }

    try {
      await sendSmtpMail({
        to: valid,
        subject: '【忠迅物流】司機入職平台電郵通知測試',
        text: '您好！這是一封來自忠迅物流司機入職平台的測試電郵。收到此信代表 SMTP 通知設定已正常運作。',
        html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:520px;color:#0f172a;">
          <h3 style="margin:0 0 8px;color:#0f2d59;">忠迅物流有限公司｜測試電郵</h3>
          <p style="margin:0;font-size:13px;color:#475569;">您好！收到此信代表司機入職平台的 SMTP 電郵通知設定已正常運作。往後司機完成登記後，系統會自動寄送摘要通知至指定電郵。</p>
        </div>`,
      });
      res.json({ ok: true, sentTo: valid });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SMTP 寄信失敗。';
      console.error('Test email failed:', msg);
      res.status(502).json({ error: `測試電郵寄送失敗，請檢查 .env 的 SMTP 設定（${msg}）。` });
    }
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
