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
const STATEMENTS_DIR = path.resolve(DATA_DIR, 'statements');
const INVOICES_DIR = path.resolve(DATA_DIR, 'invoices');
const PAYMENT_PROOFS_DIR = path.resolve(DATA_DIR, 'payment_proofs');
const FLEET_BR_DIR = path.resolve(DATA_DIR, 'fleet_br');
const FLEET_BANK_PROOFS_DIR = path.resolve(DATA_DIR, 'fleet_bank_proofs');
if (
  !DB_FILE_PATH.startsWith(DATA_DIR + path.sep) ||
  !ID_PHOTOS_DIR.startsWith(DATA_DIR + path.sep) ||
  !BANK_CARD_PHOTOS_DIR.startsWith(DATA_DIR + path.sep) ||
  !STATEMENTS_DIR.startsWith(DATA_DIR + path.sep) ||
  !INVOICES_DIR.startsWith(DATA_DIR + path.sep) ||
  !PAYMENT_PROOFS_DIR.startsWith(DATA_DIR + path.sep) ||
  !FLEET_BR_DIR.startsWith(DATA_DIR + path.sep) ||
  !FLEET_BANK_PROOFS_DIR.startsWith(DATA_DIR + path.sep)
) {
  throw new Error('Invalid DATA_DIR path configuration.');
}

const MAX_ID_PHOTO_BYTES = 1024 * 1024; // 1 MB exact server limit
const MAX_STATEMENT_PDF_BYTES = 10 * 1024 * 1024; // 10 MB PDF limit
const MAX_INVOICE_BYTES = 10 * 1024 * 1024; // 10 MB invoice PDF/JPG/PNG/WebP limit
const MAX_PAYMENT_PROOF_BYTES = 5 * 1024 * 1024; // 5 MB JPG/PNG/WebP/PDF limit
const MAX_FLEET_BR_BYTES = 10 * 1024 * 1024; // 10 MB BR PDF/JPG/PNG/WebP limit
const MAX_FLEET_BANK_PROOF_BYTES = 5 * 1024 * 1024; // 5 MB bank proof JPG/PNG/WebP/PDF limit
const DRIVER_LOGIN_REGEX = /^[A-Za-z0-9._@-]{3,40}$/;
const VALID_FLEET_STATUSES = new Set(['pending_review', 'needs_info', 'approved', 'suspended']);
const VALID_FLEET_PAYMENT_METHODS = new Set(['cheque', 'bank_transfer']);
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

interface DriverAccountRecord {
  applicationId: string;
  loginName: string;
  loginNameLower: string;
  passwordHash: string;
  enabled: boolean;
  tokenVersion: number;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

interface FleetApplicationRecord {
  id: string;
  companyName: string;
  shortName: string;
  contactName: string;
  phone: string;
  paymentMethod?: 'cheque' | 'bank_transfer';
  bankName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  brDocument?: StatementFileRecord;
  bankProofDocument?: StatementFileRecord;
  status: 'pending_review' | 'needs_info' | 'approved' | 'suspended';
  specialistNote: string;
  createdAt: string;
  updatedAt: string;
}

interface FleetAccountRecord {
  fleetId: string;
  loginName: string;
  loginNameLower: string;
  passwordHash: string;
  enabled: boolean;
  tokenVersion: number;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

interface StatementFileRecord {
  version?: number;
  storedFileName: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
}

interface StatementMessageRecord {
  id: string;
  role: 'driver' | 'fleet' | 'finance';
  action: 'uploaded' | 'feedback' | 'replied' | 'pdf_updated' | 'confirmed' | 'invoice_uploaded' | 'paid';
  text: string;
  version?: number;
  createdAt: string;
}

interface ServiceStatementRecord {
  id: string;
  targetType?: 'driver' | 'fleet';
  applicationId: string;
  fleetId?: string;
  periodTitle: string;
  amount: string;
  remark: string;
  status:
    | 'pending_confirmation'
    | 'feedback_submitted'
    | 'confirmed_pending_payout'
    | 'confirmed_pending_invoice'
    | 'invoice_uploaded_pending_payout'
    | 'paid';
  currentVersion: number;
  currentFile: StatementFileRecord;
  fileHistory: StatementFileRecord[];
  invoice?: StatementFileRecord | null;
  invoiceRemark?: string;
  paymentProof?: StatementFileRecord | null;
  paymentDate?: string;
  paymentRemark?: string;
  messages: StatementMessageRecord[];
  createdAt: string;
  updatedAt: string;
}

interface EmailNotificationConfig {
  enabled: boolean;
  recipients: string[];
}

interface ServerStore {
  applications: DriverApplication[];
  driverAccounts: DriverAccountRecord[];
  fleets: FleetApplicationRecord[];
  fleetAccounts: FleetAccountRecord[];
  statements: ServiceStatementRecord[];
  secondAppConfig: ManagedAppConfig;
  thirdAppConfig: ManagedAppConfig;
  emailNotificationConfig: EmailNotificationConfig;
  claimedPasswordHash: string | null;
}

const DEFAULT_SECOND_APP_CONFIG: ManagedAppConfig = {
  enabled: true,
  name: '港珠澳快運 App（Android APK）',
  downloadHint: '安裝時請允許「安裝未知應用程式」。帳號由專員開通。',
  downloadUrl: HKZM_APP_DEFAULT_URL,
  reminder: '已下載並安裝',
};

const DEFAULT_THIRD_APP_CONFIG: ManagedAppConfig = {
  enabled: true,
  visibleToDrivers: true,
  name: '第 3 個指定 App（國際配送端）',
  downloadHint: '下載安裝 APK，帳號由專員開通。',
  downloadUrl: THIRD_APP_DEFAULT_URL,
  reminder: '已下載並安裝',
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
      driverAccounts: Array.isArray(parsed.driverAccounts) ? parsed.driverAccounts : [],
      fleets: Array.isArray(parsed.fleets) ? parsed.fleets : [],
      fleetAccounts: Array.isArray(parsed.fleetAccounts) ? parsed.fleetAccounts : [],
      statements: Array.isArray(parsed.statements) ? parsed.statements : [],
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
      driverAccounts: [],
      fleets: [],
      fleetAccounts: [],
      statements: [],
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
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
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

function sanitizeDriverAccountSummary(account?: DriverAccountRecord | null) {
  if (!account) return null;
  return {
    applicationId: account.applicationId,
    loginName: account.loginName,
    enabled: account.enabled,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    lastLoginAt: account.lastLoginAt,
  };
}

function sanitizeAdminApplication(app: DriverApplication, store?: ServerStore) {
  const { idPhotoFileName, bankCardPhotoFileName, ...rest } = app;
  const account = store?.driverAccounts.find((acc) => acc.applicationId === app.id);
  return {
    ...rest,
    hasIdPhoto: Boolean(idPhotoFileName),
    hasBankCardPhoto: Boolean(bankCardPhotoFileName),
    driverAccount: sanitizeDriverAccountSummary(account),
  };
}

function isFleetAffiliatedDriver(app?: DriverApplication | null): boolean {
  if (!app) return false;
  if (app.affiliationType) return app.affiliationType === 'fleet';
  return Boolean(app.fleetName && app.fleetName !== '個人' && app.fleetName !== '公司車');
}

function sanitizeFleetAccountSummary(account?: FleetAccountRecord | null) {
  if (!account) return null;
  return {
    fleetId: account.fleetId,
    loginName: account.loginName,
    enabled: account.enabled,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    lastLoginAt: account.lastLoginAt,
  };
}

function sanitizeFleetResponse(fleet: FleetApplicationRecord, store?: ServerStore) {
  const account = store?.fleetAccounts.find((acc) => acc.fleetId === fleet.id);
  const { brDocument, bankProofDocument, ...rest } = fleet;
  return {
    ...rest,
    brDocument: brDocument ? sanitizeStatementFileMeta(brDocument) : null,
    bankProofDocument: bankProofDocument ? sanitizeStatementFileMeta(bankProofDocument) : null,
    fleetAccount: sanitizeFleetAccountSummary(account),
  };
}

function sanitizeStatementFileMeta(file: StatementFileRecord) {
  return {
    version: file.version,
    originalName: file.originalName,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    uploadedAt: file.uploadedAt,
  };
}

function sanitizeStatementResponse(stmt: ServiceStatementRecord, store: ServerStore) {
  const targetType: 'driver' | 'fleet' = stmt.targetType === 'fleet' ? 'fleet' : 'driver';
  const app = targetType === 'driver' ? store.applications.find((a) => a.id === stmt.applicationId) : undefined;
  const fleet = targetType === 'fleet' ? store.fleets.find((f) => f.id === stmt.fleetId) : undefined;
  return {
    id: stmt.id,
    targetType,
    applicationId: stmt.applicationId,
    driverName: app?.driverName ?? (targetType === 'driver' ? '（已刪除司機）' : ''),
    licensePlate: app?.licensePlate ?? '',
    fleetId: stmt.fleetId ?? '',
    fleetCompanyName: fleet?.companyName ?? (targetType === 'fleet' ? '（已刪除車隊）' : ''),
    fleetShortName: fleet?.shortName ?? '',
    periodTitle: stmt.periodTitle,
    amount: stmt.amount,
    remark: stmt.remark,
    status: stmt.status,
    currentVersion: stmt.currentVersion,
    currentFile: sanitizeStatementFileMeta(stmt.currentFile),
    fileHistory: (stmt.fileHistory ?? []).map(sanitizeStatementFileMeta),
    invoice: stmt.invoice ? sanitizeStatementFileMeta(stmt.invoice) : null,
    invoiceRemark: stmt.invoiceRemark ?? '',
    paymentProof: stmt.paymentProof ? sanitizeStatementFileMeta(stmt.paymentProof) : null,
    paymentDate: stmt.paymentDate ?? '',
    paymentRemark: stmt.paymentRemark ?? '',
    messages: stmt.messages ?? [],
    createdAt: stmt.createdAt,
    updatedAt: stmt.updatedAt,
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

function sanitizeOriginalFileName(raw: unknown, fallback: string): string {
  const cleaned = typeof raw === 'string' ? raw.replace(/[\r\n\t/\\<>:"|?*\x00-\x1F]+/g, '_').trim() : '';
  return (cleaned || fallback).slice(0, 120);
}

function isPdfBuffer(buffer: Buffer): boolean {
  return (
    buffer.length >= 5 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  );
}

function validateAndDecodePdf(
  dataUrl: unknown,
  maxBytes: number
): { buffer: Buffer; ext: 'pdf'; mimeType: 'application/pdf' } | null {
  if (typeof dataUrl !== 'string') return null;
  const match = dataUrl.trim().match(/^data:(application\/pdf);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;
  const base64Body = match[2].replace(/\s+/g, '');
  let buffer: Buffer;
  try {
    buffer = Buffer.from(base64Body, 'base64');
  } catch {
    return null;
  }
  if (buffer.length === 0 || buffer.length > maxBytes) return null;
  if (!isPdfBuffer(buffer)) return null;
  return { buffer, ext: 'pdf', mimeType: 'application/pdf' };
}

function validateAndDecodeProofFile(
  dataUrl: unknown,
  maxBytes: number
): { buffer: Buffer; ext: 'pdf' | 'jpg' | 'png' | 'webp'; mimeType: string } | null {
  if (typeof dataUrl !== 'string') return null;
  const trimmed = dataUrl.trim();
  if (trimmed.startsWith('data:application/pdf;')) {
    return validateAndDecodePdf(trimmed, maxBytes);
  }
  const match = trimmed.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;
  const declaredMime = match[1];
  const base64Body = match[2].replace(/\s+/g, '');
  let buffer: Buffer;
  try {
    buffer = Buffer.from(base64Body, 'base64');
  } catch {
    return null;
  }
  if (buffer.length === 0 || buffer.length > maxBytes) return null;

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

  if (declaredMime === 'image/jpeg' && isJpeg) return { buffer, ext: 'jpg', mimeType: 'image/jpeg' };
  if (declaredMime === 'image/png' && isPng) return { buffer, ext: 'png', mimeType: 'image/png' };
  if (declaredMime === 'image/webp' && isWebp) return { buffer, ext: 'webp', mimeType: 'image/webp' };
  return null;
}

async function savePrivateDocumentFile(
  dir: string,
  buffer: Buffer,
  ext: 'pdf' | 'jpg' | 'png' | 'webp'
): Promise<string> {
  await fsp.mkdir(dir, { recursive: true });
  const fileName = `${crypto.randomUUID()}.${ext}`;
  const targetPath = path.resolve(dir, fileName);
  if (!targetPath.startsWith(dir + path.sep)) {
    throw new Error('Invalid private document path.');
  }
  await fsp.writeFile(targetPath, buffer, { mode: 0o600 });
  return fileName;
}

async function sendPrivateDocument(
  res: Response,
  dir: string,
  file: StatementFileRecord | undefined | null,
  notFoundMessage: string,
  asAttachment: boolean
): Promise<void> {
  if (!file || !file.storedFileName || path.basename(file.storedFileName) !== file.storedFileName) {
    res.status(404).json({ error: notFoundMessage });
    return;
  }
  const filePath = path.resolve(dir, file.storedFileName);
  if (!filePath.startsWith(dir + path.sep)) {
    res.status(400).json({ error: '檔案路徑不合法。' });
    return;
  }
  try {
    const data = await fsp.readFile(filePath);
    const safeName = sanitizeOriginalFileName(file.originalName, file.storedFileName);
    const asciiFallback = safeName.replace(/[^\x20-\x7E]/g, '_') || 'document';
    const disposition = asAttachment ? 'attachment' : 'inline';
    res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(data);
  } catch {
    res.status(404).json({ error: notFoundMessage });
  }
}

function generateStatementId(existing: ServiceStatementRecord[]): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const prefix = `SF-${y}${m}-`;
  const nums = existing
    .filter((s) => s.id.startsWith(prefix))
    .map((s) => parseInt(s.id.slice(prefix.length), 10))
    .filter((n) => !Number.isNaN(n));
  const next = nums.length > 0 ? Math.max(...nums) + 1 : 1;
  return `${prefix}${String(next).padStart(3, '0')}`;
}

function generateFleetId(existing: FleetApplicationRecord[]): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const prefix = `FL-${y}${m}-`;
  const nums = existing
    .filter((f) => f.id.startsWith(prefix))
    .map((f) => parseInt(f.id.slice(prefix.length), 10))
    .filter((n) => !Number.isNaN(n));
  const next = nums.length > 0 ? Math.max(...nums) + 1 : 1;
  return `${prefix}${String(next).padStart(3, '0')}`;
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

function signDriverSessionToken(account: DriverAccountRecord): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const nonce = crypto.randomBytes(16).toString('hex');
  const payload = Buffer.from(
    JSON.stringify({
      role: 'driver',
      sub: account.applicationId,
      ln: account.loginName,
      tv: account.tokenVersion,
      exp: expiresAt,
      jti: nonce,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

function verifyDriverSessionToken(
  token: string
): { applicationId: string; loginName: string; tokenVersion: number } | null {
  if (!token || revokedTokens.has(token)) return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (sig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig, 'utf8'), Buffer.from(expectedSig, 'utf8'))) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      sub?: string;
      ln?: string;
      tv?: number;
      exp?: number;
    };
    if (
      decoded.role !== 'driver' ||
      typeof decoded.sub !== 'string' ||
      !decoded.sub ||
      typeof decoded.ln !== 'string' ||
      typeof decoded.tv !== 'number' ||
      typeof decoded.exp !== 'number' ||
      decoded.exp <= Date.now()
    ) {
      return null;
    }
    return {
      applicationId: decoded.sub,
      loginName: decoded.ln,
      tokenVersion: decoded.tv,
    };
  } catch {
    return null;
  }
}

async function requireDriverAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = extractBearerToken(req);
  const claims = token ? verifyDriverSessionToken(token) : null;
  if (!claims) {
    res.status(401).json({ error: '登入已過期或尚未登入，請重新登入司機專區。' });
    return;
  }
  const store = await ensureStoreLoaded();
  const account = store.driverAccounts.find((a) => a.applicationId === claims.applicationId);
  const appExists = store.applications.some((a) => a.id === claims.applicationId);
  if (!account || !appExists || !account.enabled || account.tokenVersion !== claims.tokenVersion) {
    res.status(401).json({ error: '登入帳戶已變更或停用，請重新登入。' });
    return;
  }
  res.locals.driverAuth = {
    applicationId: account.applicationId,
    loginName: account.loginName,
  };
  next();
}

function signFleetSessionToken(account: FleetAccountRecord): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const nonce = crypto.randomBytes(16).toString('hex');
  const payload = Buffer.from(
    JSON.stringify({
      role: 'fleet',
      sub: account.fleetId,
      ln: account.loginName,
      tv: account.tokenVersion,
      exp: expiresAt,
      jti: nonce,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

function verifyFleetSessionToken(
  token: string
): { fleetId: string; loginName: string; tokenVersion: number } | null {
  if (!token || revokedTokens.has(token)) return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (sig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig, 'utf8'), Buffer.from(expectedSig, 'utf8'))) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      sub?: string;
      ln?: string;
      tv?: number;
      exp?: number;
    };
    if (
      decoded.role !== 'fleet' ||
      typeof decoded.sub !== 'string' ||
      !decoded.sub ||
      typeof decoded.ln !== 'string' ||
      typeof decoded.tv !== 'number' ||
      typeof decoded.exp !== 'number' ||
      decoded.exp <= Date.now()
    ) {
      return null;
    }
    return {
      fleetId: decoded.sub,
      loginName: decoded.ln,
      tokenVersion: decoded.tv,
    };
  } catch {
    return null;
  }
}

async function requireFleetAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = extractBearerToken(req);
  const claims = token ? verifyFleetSessionToken(token) : null;
  if (!claims) {
    res.status(401).json({ error: '登入已過期或尚未登入，請重新登入車隊專區。' });
    return;
  }
  const store = await ensureStoreLoaded();
  const account = store.fleetAccounts.find((a) => a.fleetId === claims.fleetId);
  const fleet = store.fleets.find((f) => f.id === claims.fleetId);
  if (!account || !fleet || !account.enabled || account.tokenVersion !== claims.tokenVersion) {
    res.status(401).json({ error: '登入帳戶已變更或停用，請重新登入。' });
    return;
  }
  res.locals.fleetAuth = {
    fleetId: account.fleetId,
    loginName: account.loginName,
  };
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
  const defaultJsonParser = express.json({ limit: '4mb' });
  const largeUploadRouteRegex =
    /^\/api\/(fleets|admin\/fleets\/[^/]+\/(br|bank-proof)|admin\/statements(\/[^/]+\/(reply|payment-proof))?|fleet\/statements\/[^/]+\/invoice)$/;
  app.use((req, res, next) => {
    if (largeUploadRouteRegex.test(req.path)) {
      next();
      return;
    }
    defaultJsonParser(req, res, next);
  });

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
    res.json({ applications: store.applications.map((a) => sanitizeAdminApplication(a, store)) });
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

    res.json({ application: sanitizeAdminApplication(updated, store) });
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

    res.json({ application: sanitizeAdminApplication(updated, store) });
  });

  app.delete('/api/admin/applications/:id', requireAdminAuth, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const store = await ensureStoreLoaded();
    const target = store.applications.find((a) => a.id === id);
    if (!target) {
      res.status(404).json({ error: '找不到指定的司機案件。' });
      return;
    }
    const relatedStatements = store.statements.filter(
      (s) => s.targetType !== 'fleet' && s.applicationId === id
    );
    store.applications = store.applications.filter((a) => a.id !== id);
    store.driverAccounts = store.driverAccounts.filter((acc) => acc.applicationId !== id);
    store.statements = store.statements.filter(
      (s) => s.targetType === 'fleet' || s.applicationId !== id
    );
    await persistStoreAtomic(store);
    await deletePrivatePhotoFile(ID_PHOTOS_DIR, target.idPhotoFileName);
    await deletePrivatePhotoFile(BANK_CARD_PHOTOS_DIR, target.bankCardPhotoFileName);
    for (const stmt of relatedStatements) {
      for (const f of stmt.fileHistory ?? [stmt.currentFile]) {
        await deletePrivatePhotoFile(STATEMENTS_DIR, f.storedFileName);
      }
      if (stmt.invoice) {
        await deletePrivatePhotoFile(INVOICES_DIR, stmt.invoice.storedFileName);
      }
      if (stmt.paymentProof) {
        await deletePrivatePhotoFile(PAYMENT_PROOFS_DIR, stmt.paymentProof.storedFileName);
      }
    }
    res.json({ ok: true });
  });

  app.post('/api/admin/applications/seed-demo', requireAdminAuth, async (_req, res) => {
    const store = await ensureStoreLoaded();
    const existingIds = new Set(store.applications.map((a) => a.id));
    const demos = createDemoApplications().filter((d) => !existingIds.has(d.id));
    store.applications = [...demos, ...store.applications];
    await persistStoreAtomic(store);
    res.json({ applications: store.applications.map((a) => sanitizeAdminApplication(a, store)) });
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

  // ===== Admin: Driver Portal Account Management =====

  app.put('/api/admin/drivers/:applicationId/account', requireAdminAuth, async (req, res) => {
    const applicationId = sanitizeText(req.params.applicationId, 64);
    const store = await ensureStoreLoaded();
    const appExists = store.applications.some((a) => a.id === applicationId);
    if (!appExists) {
      res.status(404).json({ error: '找不到指定的司機案件。' });
      return;
    }

    const body = req.body ?? {};
    const loginName = sanitizeText(body.loginName, 40);
    const loginNameLower = loginName.toLowerCase();
    const enabled = body.enabled !== false;
    const rawPassword = typeof body.password === 'string' ? body.password.trim() : '';

    if (!DRIVER_LOGIN_REGEX.test(loginName)) {
      res.status(400).json({
        error: '登入帳號需為 3–40 位英數字或 ._@- 字元。',
      });
      return;
    }

    const conflict = store.driverAccounts.find(
      (a) => a.loginNameLower === loginNameLower && a.applicationId !== applicationId
    );
    const fleetConflict = store.fleetAccounts.find((f) => f.loginNameLower === loginNameLower);
    if (conflict || fleetConflict) {
      res.status(409).json({ error: '此登入帳號已被其他司機或車隊使用，請更換帳號。' });
      return;
    }

    const existingIdx = store.driverAccounts.findIndex((a) => a.applicationId === applicationId);
    const existing = existingIdx >= 0 ? store.driverAccounts[existingIdx] : null;

    if (!existing && rawPassword.length < MIN_PASSWORD_LENGTH) {
      res.status(400).json({ error: `首次建立帳戶時，密碼至少需要 ${MIN_PASSWORD_LENGTH} 個字元。` });
      return;
    }
    if (existing && rawPassword.length > 0 && rawPassword.length < MIN_PASSWORD_LENGTH) {
      res.status(400).json({ error: `重設密碼至少需要 ${MIN_PASSWORD_LENGTH} 個字元。` });
      return;
    }

    const now = new Date().toISOString();
    let nextPasswordHash = existing?.passwordHash ?? '';
    let nextTokenVersion = existing?.tokenVersion ?? 1;
    if (rawPassword.length > 0) {
      nextPasswordHash = await hashPassword(rawPassword);
      if (existing) nextTokenVersion += 1;
    } else if (existing && !enabled && existing.enabled) {
      nextTokenVersion += 1;
    }

    const record: DriverAccountRecord = {
      applicationId,
      loginName,
      loginNameLower,
      passwordHash: nextPasswordHash,
      enabled,
      tokenVersion: nextTokenVersion,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      lastLoginAt: existing?.lastLoginAt,
    };

    if (existingIdx >= 0) {
      store.driverAccounts[existingIdx] = record;
    } else {
      store.driverAccounts.push(record);
    }
    await persistStoreAtomic(store);

    res.json({ driverAccount: sanitizeDriverAccountSummary(record) });
  });

  // ===== Public: Fleet Onboarding Registration =====

  const fleetOnboardingJsonParser = express.json({ limit: '24mb' });
  const fleetDocJsonParser = express.json({ limit: '16mb' });

  app.post('/api/fleets', fleetOnboardingJsonParser, async (req, res) => {
    const body = req.body ?? {};
    const companyName = sanitizeText(body.companyName, 120);
    const shortName = sanitizeText(body.shortName, 40);
    const contactName = sanitizeText(body.contactName, 60);
    const phone = sanitizeText(body.phone, 40);
    const paymentMethodRaw = typeof body.paymentMethod === 'string' ? body.paymentMethod : '';

    if (!companyName || !shortName || !contactName || !phone) {
      res.status(400).json({ error: '請完整填寫公司名稱、簡稱、聯絡人與電話。' });
      return;
    }
    if (!VALID_FLEET_PAYMENT_METHODS.has(paymentMethodRaw)) {
      res.status(400).json({ error: '請選擇支付方式（支票或銀行過帳）。' });
      return;
    }

    const paymentMethod = paymentMethodRaw as 'cheque' | 'bank_transfer';
    const bankName = paymentMethod === 'bank_transfer' ? sanitizeText(body.bankName, 80) : '';
    const bankAccountName =
      paymentMethod === 'bank_transfer' ? sanitizeText(body.bankAccountName, 100) : '';
    const bankAccountNumber =
      paymentMethod === 'bank_transfer' ? sanitizeText(body.bankAccountNumber, 60) : '';

    if (paymentMethod === 'bank_transfer') {
      if (!bankName || !bankAccountName || !bankAccountNumber) {
        res.status(400).json({ error: '選擇銀行過帳時，請完整填寫銀行名稱、戶口名稱與戶口號碼。' });
        return;
      }
    }

    const hasBrInput = typeof body.brFileDataUrl === 'string' && body.brFileDataUrl.trim().length > 0;
    const hasBankProofInput =
      paymentMethod === 'bank_transfer' &&
      typeof body.bankProofFileDataUrl === 'string' &&
      body.bankProofFileDataUrl.trim().length > 0;

    let decodedBr: ReturnType<typeof validateAndDecodeProofFile> = null;
    if (hasBrInput) {
      decodedBr = validateAndDecodeProofFile(body.brFileDataUrl, MAX_FLEET_BR_BYTES);
      if (!decodedBr) {
        res.status(400).json({ error: 'BR（商業登記證）必須為有效的 PDF、JPG、PNG 或 WebP 檔案，上限 10 MB。' });
        return;
      }
    }

    let decodedBankProof: ReturnType<typeof validateAndDecodeProofFile> = null;
    if (hasBankProofInput) {
      decodedBankProof = validateAndDecodeProofFile(body.bankProofFileDataUrl, MAX_FLEET_BANK_PROOF_BYTES);
      if (!decodedBankProof) {
        res.status(400).json({ error: '銀行證明相片必須為有效的 JPG、PNG、WebP 或 PDF 檔案，上限 5 MB。' });
        return;
      }
    }

    const store = await ensureStoreLoaded();
    const now = new Date().toISOString();
    const fleetId = generateFleetId(store.fleets);

    let brDocument: StatementFileRecord | undefined;
    let bankProofDocument: StatementFileRecord | undefined;
    const createdFiles: Array<{ dir: string; fileName: string }> = [];

    try {
      if (decodedBr) {
        const storedBrName = await savePrivateDocumentFile(FLEET_BR_DIR, decodedBr.buffer, decodedBr.ext);
        createdFiles.push({ dir: FLEET_BR_DIR, fileName: storedBrName });
        brDocument = {
          storedFileName: storedBrName,
          originalName: sanitizeOriginalFileName(body.brFileName, `${fleetId}_BR.${decodedBr.ext}`),
          mimeType: decodedBr.mimeType,
          sizeBytes: decodedBr.buffer.length,
          uploadedAt: now,
        };
      }

      if (decodedBankProof) {
        const storedProofName = await savePrivateDocumentFile(
          FLEET_BANK_PROOFS_DIR,
          decodedBankProof.buffer,
          decodedBankProof.ext
        );
        createdFiles.push({ dir: FLEET_BANK_PROOFS_DIR, fileName: storedProofName });
        bankProofDocument = {
          storedFileName: storedProofName,
          originalName: sanitizeOriginalFileName(
            body.bankProofFileName,
            `${fleetId}_bank_proof.${decodedBankProof.ext}`
          ),
          mimeType: decodedBankProof.mimeType,
          sizeBytes: decodedBankProof.buffer.length,
          uploadedAt: now,
        };
      }

      const fleet: FleetApplicationRecord = {
        id: fleetId,
        companyName,
        shortName,
        contactName,
        phone,
        paymentMethod,
        bankName,
        bankAccountName,
        bankAccountNumber,
        brDocument,
        bankProofDocument,
        status: 'pending_review',
        specialistNote: '',
        createdAt: now,
        updatedAt: now,
      };

      store.fleets.unshift(fleet);
      await persistStoreAtomic(store);
      res.status(201).json({ fleet: sanitizeFleetResponse(fleet, store) });
    } catch (err) {
      store.fleets = store.fleets.filter((f) => f.id !== fleetId);
      for (const item of createdFiles) {
        await deletePrivatePhotoFile(item.dir, item.fileName);
      }
      throw err;
    }
  });

  // ===== Admin: Fleet Onboarding & Account Management =====

  app.get('/api/admin/fleets', requireAdminAuth, async (_req, res) => {
    const store = await ensureStoreLoaded();
    const list = [...store.fleets]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((f) => sanitizeFleetResponse(f, store));
    res.json({ fleets: list });
  });

  app.patch('/api/admin/fleets/:id', requireAdminAuth, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const store = await ensureStoreLoaded();
    const idx = store.fleets.findIndex((f) => f.id === id);
    if (idx === -1) {
      res.status(404).json({ error: '找不到指定的車隊資料。' });
      return;
    }

    const existing = store.fleets[idx];
    const body = req.body ?? {};
    const companyName =
      typeof body.companyName === 'string' ? sanitizeText(body.companyName, 120) : existing.companyName;
    const shortName =
      typeof body.shortName === 'string' ? sanitizeText(body.shortName, 40) : existing.shortName;
    const contactName =
      typeof body.contactName === 'string' ? sanitizeText(body.contactName, 60) : existing.contactName;
    const phone = typeof body.phone === 'string' ? sanitizeText(body.phone, 40) : existing.phone;
    const specialistNote =
      typeof body.specialistNote === 'string'
        ? sanitizeText(body.specialistNote, 500)
        : existing.specialistNote;
    const statusRaw = typeof body.status === 'string' ? body.status : existing.status;
    if (!VALID_FLEET_STATUSES.has(statusRaw)) {
      res.status(400).json({ error: '無效的車隊審批狀態。' });
      return;
    }
    if (!companyName || !shortName || !contactName || !phone) {
      res.status(400).json({ error: '公司名稱、簡稱、聯絡人與電話皆不可為空。' });
      return;
    }

    let nextPaymentMethod = existing.paymentMethod;
    if (body.paymentMethod !== undefined && body.paymentMethod !== '') {
      if (typeof body.paymentMethod !== 'string' || !VALID_FLEET_PAYMENT_METHODS.has(body.paymentMethod)) {
        res.status(400).json({ error: '無效的支付方式（僅支援支票或銀行過帳）。' });
        return;
      }
      nextPaymentMethod = body.paymentMethod as 'cheque' | 'bank_transfer';
    } else if (body.paymentMethod === '') {
      nextPaymentMethod = undefined;
    }

    let nextBankName = existing.bankName ?? '';
    let nextBankAccountName = existing.bankAccountName ?? '';
    let nextBankAccountNumber = existing.bankAccountNumber ?? '';

    if (typeof body.bankName === 'string') nextBankName = sanitizeText(body.bankName, 80);
    if (typeof body.bankAccountName === 'string') {
      nextBankAccountName = sanitizeText(body.bankAccountName, 100);
    }
    if (typeof body.bankAccountNumber === 'string') {
      nextBankAccountNumber = sanitizeText(body.bankAccountNumber, 60);
    }

    if (nextPaymentMethod === 'bank_transfer') {
      if (!nextBankName || !nextBankAccountName || !nextBankAccountNumber) {
        res.status(400).json({ error: '選擇銀行過帳時，請完整填寫銀行名稱、戶口名稱與戶口號碼。' });
        return;
      }
    }

    const updated: FleetApplicationRecord = {
      ...existing,
      companyName,
      shortName,
      contactName,
      phone,
      paymentMethod: nextPaymentMethod,
      bankName: nextBankName,
      bankAccountName: nextBankAccountName,
      bankAccountNumber: nextBankAccountNumber,
      specialistNote,
      status: statusRaw as FleetApplicationRecord['status'],
      updatedAt: new Date().toISOString(),
    };
    store.fleets[idx] = updated;
    await persistStoreAtomic(store);
    res.json({ fleet: sanitizeFleetResponse(updated, store) });
  });

  app.get('/api/admin/fleets/:id/br', requireAdminAuth, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const asAttachment = req.query.download === '1';
    const store = await ensureStoreLoaded();
    const fleet = store.fleets.find((f) => f.id === id);
    if (!fleet) {
      res.status(404).json({ error: '找不到指定的車隊資料。' });
      return;
    }
    await sendPrivateDocument(res, FLEET_BR_DIR, fleet.brDocument, '此車隊尚未上傳 BR（商業登記證）。', asAttachment);
  });

  app.put('/api/admin/fleets/:id/br', requireAdminAuth, fleetDocJsonParser, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const store = await ensureStoreLoaded();
    const idx = store.fleets.findIndex((f) => f.id === id);
    if (idx === -1) {
      res.status(404).json({ error: '找不到指定的車隊資料。' });
      return;
    }
    const body = req.body ?? {};
    const decoded = validateAndDecodeProofFile(body.fileDataUrl, MAX_FLEET_BR_BYTES);
    if (!decoded) {
      res.status(400).json({ error: 'BR（商業登記證）必須為有效的 PDF、JPG、PNG 或 WebP 檔案，上限 10 MB。' });
      return;
    }

    const existing = store.fleets[idx];
    const storedFileName = await savePrivateDocumentFile(FLEET_BR_DIR, decoded.buffer, decoded.ext);
    const now = new Date().toISOString();
    const obsoleteFile = existing.brDocument?.storedFileName;
    const updated: FleetApplicationRecord = {
      ...existing,
      brDocument: {
        storedFileName,
        originalName: sanitizeOriginalFileName(body.fileName, `${id}_BR.${decoded.ext}`),
        mimeType: decoded.mimeType,
        sizeBytes: decoded.buffer.length,
        uploadedAt: now,
      },
      updatedAt: now,
    };

    try {
      store.fleets[idx] = updated;
      await persistStoreAtomic(store);
    } catch (err) {
      store.fleets[idx] = existing;
      await deletePrivatePhotoFile(FLEET_BR_DIR, storedFileName);
      throw err;
    }
    if (obsoleteFile) {
      await deletePrivatePhotoFile(FLEET_BR_DIR, obsoleteFile);
    }
    res.json({ fleet: sanitizeFleetResponse(updated, store) });
  });

  app.delete('/api/admin/fleets/:id/br', requireAdminAuth, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const store = await ensureStoreLoaded();
    const idx = store.fleets.findIndex((f) => f.id === id);
    if (idx === -1) {
      res.status(404).json({ error: '找不到指定的車隊資料。' });
      return;
    }
    const existing = store.fleets[idx];
    const obsoleteFile = existing.brDocument?.storedFileName;
    const updated: FleetApplicationRecord = {
      ...existing,
      brDocument: undefined,
      updatedAt: new Date().toISOString(),
    };
    store.fleets[idx] = updated;
    await persistStoreAtomic(store);
    if (obsoleteFile) {
      await deletePrivatePhotoFile(FLEET_BR_DIR, obsoleteFile);
    }
    res.json({ fleet: sanitizeFleetResponse(updated, store) });
  });

  app.get('/api/admin/fleets/:id/bank-proof', requireAdminAuth, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const asAttachment = req.query.download === '1';
    const store = await ensureStoreLoaded();
    const fleet = store.fleets.find((f) => f.id === id);
    if (!fleet) {
      res.status(404).json({ error: '找不到指定的車隊資料。' });
      return;
    }
    await sendPrivateDocument(
      res,
      FLEET_BANK_PROOFS_DIR,
      fleet.bankProofDocument,
      '此車隊尚未上傳銀行證明相片。',
      asAttachment
    );
  });

  app.put('/api/admin/fleets/:id/bank-proof', requireAdminAuth, fleetDocJsonParser, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const store = await ensureStoreLoaded();
    const idx = store.fleets.findIndex((f) => f.id === id);
    if (idx === -1) {
      res.status(404).json({ error: '找不到指定的車隊資料。' });
      return;
    }
    const body = req.body ?? {};
    const decoded = validateAndDecodeProofFile(body.fileDataUrl, MAX_FLEET_BANK_PROOF_BYTES);
    if (!decoded) {
      res.status(400).json({ error: '銀行證明相片必須為有效的 JPG、PNG、WebP 或 PDF 檔案，上限 5 MB。' });
      return;
    }

    const existing = store.fleets[idx];
    const storedFileName = await savePrivateDocumentFile(
      FLEET_BANK_PROOFS_DIR,
      decoded.buffer,
      decoded.ext
    );
    const now = new Date().toISOString();
    const obsoleteFile = existing.bankProofDocument?.storedFileName;
    const updated: FleetApplicationRecord = {
      ...existing,
      bankProofDocument: {
        storedFileName,
        originalName: sanitizeOriginalFileName(body.fileName, `${id}_bank_proof.${decoded.ext}`),
        mimeType: decoded.mimeType,
        sizeBytes: decoded.buffer.length,
        uploadedAt: now,
      },
      updatedAt: now,
    };

    try {
      store.fleets[idx] = updated;
      await persistStoreAtomic(store);
    } catch (err) {
      store.fleets[idx] = existing;
      await deletePrivatePhotoFile(FLEET_BANK_PROOFS_DIR, storedFileName);
      throw err;
    }
    if (obsoleteFile) {
      await deletePrivatePhotoFile(FLEET_BANK_PROOFS_DIR, obsoleteFile);
    }
    res.json({ fleet: sanitizeFleetResponse(updated, store) });
  });

  app.delete('/api/admin/fleets/:id/bank-proof', requireAdminAuth, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const store = await ensureStoreLoaded();
    const idx = store.fleets.findIndex((f) => f.id === id);
    if (idx === -1) {
      res.status(404).json({ error: '找不到指定的車隊資料。' });
      return;
    }
    const existing = store.fleets[idx];
    const obsoleteFile = existing.bankProofDocument?.storedFileName;
    const updated: FleetApplicationRecord = {
      ...existing,
      bankProofDocument: undefined,
      updatedAt: new Date().toISOString(),
    };
    store.fleets[idx] = updated;
    await persistStoreAtomic(store);
    if (obsoleteFile) {
      await deletePrivatePhotoFile(FLEET_BANK_PROOFS_DIR, obsoleteFile);
    }
    res.json({ fleet: sanitizeFleetResponse(updated, store) });
  });

  app.put('/api/admin/fleets/:fleetId/account', requireAdminAuth, async (req, res) => {
    const fleetId = sanitizeText(req.params.fleetId, 64);
    const store = await ensureStoreLoaded();
    const fleetExists = store.fleets.some((f) => f.id === fleetId);
    if (!fleetExists) {
      res.status(404).json({ error: '找不到指定的車隊資料。' });
      return;
    }

    const body = req.body ?? {};
    const loginName = sanitizeText(body.loginName, 40);
    const loginNameLower = loginName.toLowerCase();
    const enabled = body.enabled !== false;
    const rawPassword = typeof body.password === 'string' ? body.password.trim() : '';

    if (!DRIVER_LOGIN_REGEX.test(loginName)) {
      res.status(400).json({ error: '登入帳號需為 3–40 位英數字或 ._@- 字元。' });
      return;
    }

    const fleetConflict = store.fleetAccounts.find(
      (a) => a.loginNameLower === loginNameLower && a.fleetId !== fleetId
    );
    const driverConflict = store.driverAccounts.find((a) => a.loginNameLower === loginNameLower);
    if (fleetConflict || driverConflict) {
      res.status(409).json({ error: '此登入帳號已被其他車隊或司機使用，請更換帳號。' });
      return;
    }

    const existingIdx = store.fleetAccounts.findIndex((a) => a.fleetId === fleetId);
    const existing = existingIdx >= 0 ? store.fleetAccounts[existingIdx] : null;

    if (!existing && rawPassword.length < MIN_PASSWORD_LENGTH) {
      res.status(400).json({ error: `首次建立帳戶時，密碼至少需要 ${MIN_PASSWORD_LENGTH} 個字元。` });
      return;
    }
    if (existing && rawPassword.length > 0 && rawPassword.length < MIN_PASSWORD_LENGTH) {
      res.status(400).json({ error: `重設密碼至少需要 ${MIN_PASSWORD_LENGTH} 個字元。` });
      return;
    }

    const now = new Date().toISOString();
    let nextPasswordHash = existing?.passwordHash ?? '';
    let nextTokenVersion = existing?.tokenVersion ?? 1;
    if (rawPassword.length > 0) {
      nextPasswordHash = await hashPassword(rawPassword);
      if (existing) nextTokenVersion += 1;
    } else if (existing && !enabled && existing.enabled) {
      nextTokenVersion += 1;
    }

    const record: FleetAccountRecord = {
      fleetId,
      loginName,
      loginNameLower,
      passwordHash: nextPasswordHash,
      enabled,
      tokenVersion: nextTokenVersion,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      lastLoginAt: existing?.lastLoginAt,
    };

    if (existingIdx >= 0) {
      store.fleetAccounts[existingIdx] = record;
    } else {
      store.fleetAccounts.push(record);
    }
    await persistStoreAtomic(store);

    res.json({ fleetAccount: sanitizeFleetAccountSummary(record) });
  });

  app.delete('/api/admin/fleets/:id', requireAdminAuth, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const store = await ensureStoreLoaded();
    const targetFleet = store.fleets.find((f) => f.id === id);
    if (!targetFleet) {
      res.status(404).json({ error: '找不到指定的車隊資料。' });
      return;
    }

    const doomedStatements = store.statements.filter(
      (s) => s.targetType === 'fleet' && s.fleetId === id
    );
    store.fleets = store.fleets.filter((f) => f.id !== id);
    store.fleetAccounts = store.fleetAccounts.filter((a) => a.fleetId !== id);
    store.statements = store.statements.filter(
      (s) => !(s.targetType === 'fleet' && s.fleetId === id)
    );
    await persistStoreAtomic(store);

    if (targetFleet.brDocument) {
      await deletePrivatePhotoFile(FLEET_BR_DIR, targetFleet.brDocument.storedFileName);
    }
    if (targetFleet.bankProofDocument) {
      await deletePrivatePhotoFile(FLEET_BANK_PROOFS_DIR, targetFleet.bankProofDocument.storedFileName);
    }
    for (const stmt of doomedStatements) {
      for (const f of stmt.fileHistory ?? [stmt.currentFile]) {
        await deletePrivatePhotoFile(STATEMENTS_DIR, f.storedFileName);
      }
      if (stmt.invoice) {
        await deletePrivatePhotoFile(INVOICES_DIR, stmt.invoice.storedFileName);
      }
      if (stmt.paymentProof) {
        await deletePrivatePhotoFile(PAYMENT_PROOFS_DIR, stmt.paymentProof.storedFileName);
      }
    }
    res.json({ ok: true });
  });

  // ===== Admin: Finance Service Fee Statements =====

  const statementJsonParser = express.json({ limit: '16mb' });
  const proofJsonParser = express.json({ limit: '10mb' });
  const invoiceJsonParser = express.json({ limit: '16mb' });

  app.get('/api/admin/statements', requireAdminAuth, async (_req, res) => {
    const store = await ensureStoreLoaded();
    const list = [...store.statements]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((s) => sanitizeStatementResponse(s, store));
    res.json({ statements: list });
  });

  app.post('/api/admin/statements', requireAdminAuth, statementJsonParser, async (req, res) => {
    const body = req.body ?? {};
    const targetType: 'driver' | 'fleet' = body.targetType === 'fleet' ? 'fleet' : 'driver';
    const applicationId = sanitizeText(body.applicationId, 64);
    const fleetId = sanitizeText(body.fleetId, 64);
    const periodTitle = sanitizeText(body.periodTitle, 80);
    const amount = sanitizeText(body.amount, 40);
    const remark = sanitizeText(body.remark, 500);

    const store = await ensureStoreLoaded();
    if (targetType === 'fleet') {
      const targetFleet = store.fleets.find((f) => f.id === fleetId);
      if (!targetFleet) {
        res.status(404).json({ error: '找不到指定的車隊資料。' });
        return;
      }
    } else {
      const targetApp = store.applications.find((a) => a.id === applicationId);
      if (!targetApp) {
        res.status(404).json({ error: '找不到指定的司機案件。' });
        return;
      }
      if (isFleetAffiliatedDriver(targetApp)) {
        res.status(400).json({ error: '所屬車隊的司機不設個人服務費單，請改選「車隊」對象上傳。' });
        return;
      }
    }

    if (!periodTitle) {
      res.status(400).json({ error: '請填寫服務費單期數或標題（例如：2026年12月 第1期）。' });
      return;
    }

    const decoded = validateAndDecodePdf(body.fileDataUrl, MAX_STATEMENT_PDF_BYTES);
    if (!decoded) {
      res.status(400).json({ error: '服務費單必須為有效的 PDF 檔案，上限 10 MB。' });
      return;
    }

    const storedFileName = await savePrivateDocumentFile(STATEMENTS_DIR, decoded.buffer, 'pdf');
    const now = new Date().toISOString();
    const id = generateStatementId(store.statements);
    const originalName = sanitizeOriginalFileName(body.fileName, `${id}_v1.pdf`);

    const fileRecord: StatementFileRecord = {
      version: 1,
      storedFileName,
      originalName: originalName.toLowerCase().endsWith('.pdf') ? originalName : `${originalName}.pdf`,
      mimeType: 'application/pdf',
      sizeBytes: decoded.buffer.length,
      uploadedAt: now,
    };

    const statement: ServiceStatementRecord = {
      id,
      targetType,
      applicationId: targetType === 'driver' ? applicationId : '',
      fleetId: targetType === 'fleet' ? fleetId : '',
      periodTitle,
      amount,
      remark,
      status: 'pending_confirmation',
      currentVersion: 1,
      currentFile: fileRecord,
      fileHistory: [fileRecord],
      invoice: null,
      invoiceRemark: '',
      paymentProof: null,
      paymentDate: '',
      paymentRemark: '',
      messages: [
        {
          id: crypto.randomUUID(),
          role: 'finance',
          action: 'uploaded',
          text:
            remark ||
            (targetType === 'fleet'
              ? '已上傳第 1 版車隊服務費單 PDF，請車隊核對確認後上傳發票。'
              : '已上傳第 1 版服務費單 PDF，請司機核對確認。'),
          version: 1,
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    try {
      store.statements.unshift(statement);
      await persistStoreAtomic(store);
    } catch (err) {
      store.statements = store.statements.filter((s) => s.id !== id);
      await deletePrivatePhotoFile(STATEMENTS_DIR, storedFileName);
      throw err;
    }

    res.status(201).json({ statement: sanitizeStatementResponse(statement, store) });
  });

  app.post('/api/admin/statements/:id/reply', requireAdminAuth, statementJsonParser, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const body = req.body ?? {};
    const replyText = sanitizeText(body.replyText, 1000);
    const hasNewPdf = typeof body.fileDataUrl === 'string' && body.fileDataUrl.trim().length > 0;
    const nextAmount = typeof body.amount === 'string' ? sanitizeText(body.amount, 40) : undefined;

    if (!replyText && !hasNewPdf) {
      res.status(400).json({ error: '請輸入回覆意見或上傳新版 PDF。' });
      return;
    }

    const store = await ensureStoreLoaded();
    const idx = store.statements.findIndex((s) => s.id === id);
    if (idx === -1) {
      res.status(404).json({ error: '找不到指定的服務費單。' });
      return;
    }
    const existing = store.statements[idx];
    if (existing.status === 'paid') {
      res.status(400).json({ error: '此單據已過帳完成，無法再修改或要求重新確認。' });
      return;
    }

    let nextVersion = existing.currentVersion;
    let nextCurrentFile = existing.currentFile;
    let nextFileHistory = [...(existing.fileHistory ?? [existing.currentFile])];
    let savedNewFile: string | undefined;
    const now = new Date().toISOString();
    const newMessages: StatementMessageRecord[] = [];

    if (hasNewPdf) {
      const decoded = validateAndDecodePdf(body.fileDataUrl, MAX_STATEMENT_PDF_BYTES);
      if (!decoded) {
        res.status(400).json({ error: '新版服務費單必須為有效的 PDF 檔案，上限 10 MB。' });
        return;
      }
      savedNewFile = await savePrivateDocumentFile(STATEMENTS_DIR, decoded.buffer, 'pdf');
      nextVersion += 1;
      const originalName = sanitizeOriginalFileName(body.fileName, `${id}_v${nextVersion}.pdf`);
      const newFileRecord: StatementFileRecord = {
        version: nextVersion,
        storedFileName: savedNewFile,
        originalName: originalName.toLowerCase().endsWith('.pdf') ? originalName : `${originalName}.pdf`,
        mimeType: 'application/pdf',
        sizeBytes: decoded.buffer.length,
        uploadedAt: now,
      };
      nextCurrentFile = newFileRecord;
      nextFileHistory.push(newFileRecord);
      newMessages.push({
        id: crypto.randomUUID(),
        role: 'finance',
        action: 'pdf_updated',
        text: replyText || `已更新服務費單至第 ${nextVersion} 版，請重新核對確認。`,
        version: nextVersion,
        createdAt: now,
      });
    } else if (replyText) {
      newMessages.push({
        id: crypto.randomUUID(),
        role: 'finance',
        action: 'replied',
        text: replyText,
        version: existing.currentVersion,
        createdAt: now,
      });
    }

    const updated: ServiceStatementRecord = {
      ...existing,
      amount: nextAmount !== undefined ? nextAmount : existing.amount,
      status: 'pending_confirmation',
      currentVersion: nextVersion,
      currentFile: nextCurrentFile,
      fileHistory: nextFileHistory,
      messages: [...(existing.messages ?? []), ...newMessages],
      updatedAt: now,
    };

    try {
      store.statements[idx] = updated;
      await persistStoreAtomic(store);
    } catch (err) {
      store.statements[idx] = existing;
      if (savedNewFile) await deletePrivatePhotoFile(STATEMENTS_DIR, savedNewFile);
      throw err;
    }

    res.json({ statement: sanitizeStatementResponse(updated, store) });
  });

  app.post(
    '/api/admin/statements/:id/payment-proof',
    requireAdminAuth,
    proofJsonParser,
    async (req, res) => {
      const id = sanitizeText(req.params.id, 64);
      const body = req.body ?? {};
      const paymentDate = sanitizeText(body.paymentDate, 32);
      const paymentRemark = sanitizeText(body.paymentRemark, 400);

      const store = await ensureStoreLoaded();
      const idx = store.statements.findIndex((s) => s.id === id);
      if (idx === -1) {
        res.status(404).json({ error: '找不到指定的服務費單。' });
        return;
      }
      const existing = store.statements[idx];
      const isFleetStmt = existing.targetType === 'fleet';
      if (isFleetStmt) {
        if (existing.status !== 'invoice_uploaded_pending_payout' && existing.status !== 'paid') {
          res.status(400).json({ error: '需待車隊確認並上傳發票後，才可上傳過帳憑證。' });
          return;
        }
      } else if (existing.status !== 'confirmed_pending_payout' && existing.status !== 'paid') {
        res.status(400).json({ error: '需待司機確認單據後，才可上傳過帳憑證。' });
        return;
      }

      const decoded = validateAndDecodeProofFile(body.fileDataUrl, MAX_PAYMENT_PROOF_BYTES);
      if (!decoded) {
        res.status(400).json({ error: '過帳憑證必須為 JPG、PNG、WebP 或 PDF，上限 5 MB。' });
        return;
      }

      const storedFileName = await savePrivateDocumentFile(PAYMENT_PROOFS_DIR, decoded.buffer, decoded.ext);
      const now = new Date().toISOString();
      const fallbackName = `${id}_proof.${decoded.ext}`;
      const originalName = sanitizeOriginalFileName(body.fileName, fallbackName);
      const proofRecord: StatementFileRecord = {
        storedFileName,
        originalName,
        mimeType: decoded.mimeType,
        sizeBytes: decoded.buffer.length,
        uploadedAt: now,
      };
      const obsoleteProof = existing.paymentProof?.storedFileName;
      const isReplace = existing.status === 'paid';

      const updated: ServiceStatementRecord = {
        ...existing,
        status: 'paid',
        paymentProof: proofRecord,
        paymentDate: paymentDate || now.slice(0, 10),
        paymentRemark,
        messages: [
          ...(existing.messages ?? []),
          {
            id: crypto.randomUUID(),
            role: 'finance',
            action: 'paid',
            text:
              paymentRemark ||
              (isReplace
                ? `已更新過帳憑證（過帳日期：${paymentDate || now.slice(0, 10)}）。`
                : `財務已完成過帳並上傳憑證（過帳日期：${paymentDate || now.slice(0, 10)}）。`),
            createdAt: now,
          },
        ],
        updatedAt: now,
      };

      try {
        store.statements[idx] = updated;
        await persistStoreAtomic(store);
      } catch (err) {
        store.statements[idx] = existing;
        await deletePrivatePhotoFile(PAYMENT_PROOFS_DIR, storedFileName);
        throw err;
      }
      if (obsoleteProof) {
        await deletePrivatePhotoFile(PAYMENT_PROOFS_DIR, obsoleteProof);
      }

      res.json({ statement: sanitizeStatementResponse(updated, store) });
    }
  );

  app.get('/api/admin/statements/:id/pdf', requireAdminAuth, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const versionParam = req.query.version ? parseInt(String(req.query.version), 10) : null;
    const asAttachment = req.query.download === '1';
    const store = await ensureStoreLoaded();
    const stmt = store.statements.find((s) => s.id === id);
    if (!stmt) {
      res.status(404).json({ error: '找不到指定的服務費單。' });
      return;
    }
    const targetFile =
      versionParam && !Number.isNaN(versionParam)
        ? (stmt.fileHistory ?? []).find((f) => f.version === versionParam) ?? stmt.currentFile
        : stmt.currentFile;
    await sendPrivateDocument(res, STATEMENTS_DIR, targetFile, '找不到服務費單 PDF 檔案。', asAttachment);
  });

  app.get('/api/admin/statements/:id/invoice', requireAdminAuth, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const asAttachment = req.query.download === '1';
    const store = await ensureStoreLoaded();
    const stmt = store.statements.find((s) => s.id === id);
    await sendPrivateDocument(res, INVOICES_DIR, stmt?.invoice, '尚未上傳發票檔案。', asAttachment);
  });

  app.get('/api/admin/statements/:id/payment-proof', requireAdminAuth, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const asAttachment = req.query.download === '1';
    const store = await ensureStoreLoaded();
    const stmt = store.statements.find((s) => s.id === id);
    await sendPrivateDocument(
      res,
      PAYMENT_PROOFS_DIR,
      stmt?.paymentProof,
      '找不到過帳憑證檔案。',
      asAttachment
    );
  });

  app.delete('/api/admin/statements/:id', requireAdminAuth, async (req, res) => {
    const id = sanitizeText(req.params.id, 64);
    const store = await ensureStoreLoaded();
    const target = store.statements.find((s) => s.id === id);
    if (!target) {
      res.status(404).json({ error: '找不到指定的服務費單。' });
      return;
    }
    store.statements = store.statements.filter((s) => s.id !== id);
    await persistStoreAtomic(store);
    for (const f of target.fileHistory ?? [target.currentFile]) {
      await deletePrivatePhotoFile(STATEMENTS_DIR, f.storedFileName);
    }
    if (target.invoice) {
      await deletePrivatePhotoFile(INVOICES_DIR, target.invoice.storedFileName);
    }
    if (target.paymentProof) {
      await deletePrivatePhotoFile(PAYMENT_PROOFS_DIR, target.paymentProof.storedFileName);
    }
    res.json({ ok: true });
  });

  // ===== Unified Portal Login (Auto-detects Driver or Fleet) =====

  app.post('/api/portal/login', async (req, res) => {
    const body = req.body ?? {};
    const loginName = sanitizeText(body.loginName, 40);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!loginName || !password) {
      res.status(400).json({ error: '請輸入登入帳號與密碼。' });
      return;
    }

    const clientIp = getClientKey(req);
    const ipLimit = checkRateLimit(`portal-ip:${clientIp}`);
    const acctLimit = checkRateLimit(`portal:${clientIp}:${loginName.toLowerCase()}`);
    if (!ipLimit.allowed || !acctLimit.allowed) {
      const retry = Math.max(ipLimit.retryMinutes ?? 1, acctLimit.retryMinutes ?? 1);
      res.status(429).json({ error: `嘗試次數過多，請於 ${retry} 分鐘後再試。` });
      return;
    }

    const store = await ensureStoreLoaded();
    const lower = loginName.toLowerCase();

    const driverAccount = store.driverAccounts.find((a) => a.loginNameLower === lower);
    if (driverAccount) {
      if (!driverAccount.enabled || !(await verifyPasswordHash(password, driverAccount.passwordHash))) {
        recordFailedAttempt(`portal:${clientIp}:${lower}`);
        res.status(401).json({ error: '帳號或密碼不正確，或帳戶已停用。' });
        return;
      }
      failedAttempts.delete(`portal:${clientIp}:${lower}`);
      driverAccount.lastLoginAt = new Date().toISOString();
      await persistStoreAtomic(store);

      const session = signDriverSessionToken(driverAccount);
      const profile = store.applications.find((a) => a.id === driverAccount.applicationId);
      const fleetDriver = isFleetAffiliatedDriver(profile);
      const statements = fleetDriver
        ? []
        : store.statements
            .filter((s) => s.targetType !== 'fleet' && s.applicationId === driverAccount.applicationId)
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
            .map((s) => sanitizeStatementResponse(s, store));

      res.json({
        role: 'driver',
        token: session.token,
        expiresAt: session.expiresAt,
        account: sanitizeDriverAccountSummary(driverAccount),
        profile: profile ? sanitizeAdminApplication(profile, store) : null,
        statements,
      });
      return;
    }

    const fleetAccount = store.fleetAccounts.find((a) => a.loginNameLower === lower);
    if (fleetAccount) {
      if (!fleetAccount.enabled || !(await verifyPasswordHash(password, fleetAccount.passwordHash))) {
        recordFailedAttempt(`portal:${clientIp}:${lower}`);
        res.status(401).json({ error: '帳號或密碼不正確，或帳戶已停用。' });
        return;
      }
      failedAttempts.delete(`portal:${clientIp}:${lower}`);
      fleetAccount.lastLoginAt = new Date().toISOString();
      await persistStoreAtomic(store);

      const session = signFleetSessionToken(fleetAccount);
      const fleet = store.fleets.find((f) => f.id === fleetAccount.fleetId);
      const statements = store.statements
        .filter((s) => s.targetType === 'fleet' && s.fleetId === fleetAccount.fleetId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((s) => sanitizeStatementResponse(s, store));

      res.json({
        role: 'fleet',
        token: session.token,
        expiresAt: session.expiresAt,
        account: sanitizeFleetAccountSummary(fleetAccount),
        fleet: fleet ? sanitizeFleetResponse(fleet, store) : null,
        statements,
      });
      return;
    }

    recordFailedAttempt(`portal:${clientIp}:${lower}`);
    res.status(401).json({ error: '帳號或密碼不正確，或帳戶已停用。' });
  });

  app.post('/api/portal/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      revokedTokens.add(token);
      if (revokedTokens.size > 1000) revokedTokens.clear();
    }
    res.json({ ok: true });
  });

  app.post('/api/portal/change-password', async (req, res) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: '登入已過期或尚未登入，請重新登入。' });
      return;
    }

    const driverClaims = verifyDriverSessionToken(token);
    const fleetClaims = driverClaims ? null : verifyFleetSessionToken(token);
    if (!driverClaims && !fleetClaims) {
      res.status(401).json({ error: '登入已過期或尚未登入，請重新登入。' });
      return;
    }

    const body = req.body ?? {};
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const rawNewPassword = typeof body.newPassword === 'string' ? body.newPassword.trim() : '';

    if (!currentPassword) {
      res.status(400).json({ error: '請輸入目前密碼。' });
      return;
    }
    if (rawNewPassword.length < MIN_PASSWORD_LENGTH) {
      res.status(400).json({ error: `新密碼至少需要 ${MIN_PASSWORD_LENGTH} 個字元。` });
      return;
    }
    if (rawNewPassword.length > 128) {
      res.status(400).json({ error: '新密碼長度不可超過 128 個字元。' });
      return;
    }
    if (rawNewPassword === currentPassword) {
      res.status(400).json({ error: '新密碼不可與目前密碼相同。' });
      return;
    }

    const roleKey = driverClaims
      ? `pwchange:driver:${driverClaims.applicationId}`
      : `pwchange:fleet:${fleetClaims!.fleetId}`;
    const limit = checkRateLimit(roleKey);
    if (!limit.allowed) {
      res.status(429).json({
        error: `嘗試次數過多，請於 ${limit.retryMinutes ?? 1} 分鐘後再試。`,
      });
      return;
    }

    const store = await ensureStoreLoaded();
    const nowIso = new Date().toISOString();

    if (driverClaims) {
      const account = store.driverAccounts.find((a) => a.applicationId === driverClaims.applicationId);
      const appExists = store.applications.some((a) => a.id === driverClaims.applicationId);
      if (!account || !appExists || !account.enabled || account.tokenVersion !== driverClaims.tokenVersion) {
        res.status(401).json({ error: '登入帳戶已變更或停用，請重新登入。' });
        return;
      }

      const ok = await verifyPasswordHash(currentPassword, account.passwordHash);
      if (!ok) {
        recordFailedAttempt(roleKey);
        res.status(401).json({ code: 'INVALID_CURRENT_PASSWORD', error: '目前密碼不正確。' });
        return;
      }

      failedAttempts.delete(roleKey);
      account.passwordHash = await hashPassword(rawNewPassword);
      account.tokenVersion += 1;
      account.updatedAt = nowIso;
      await persistStoreAtomic(store);

      revokedTokens.add(token);
      if (revokedTokens.size > 1000) revokedTokens.clear();

      const session = signDriverSessionToken(account);
      res.json({
        ok: true,
        role: 'driver',
        token: session.token,
        expiresAt: session.expiresAt,
        account: sanitizeDriverAccountSummary(account),
      });
      return;
    }

    const account = store.fleetAccounts.find((a) => a.fleetId === fleetClaims!.fleetId);
    const fleetExists = store.fleets.some((f) => f.id === fleetClaims!.fleetId);
    if (!account || !fleetExists || !account.enabled || account.tokenVersion !== fleetClaims!.tokenVersion) {
      res.status(401).json({ error: '登入帳戶已變更或停用，請重新登入。' });
      return;
    }

    const ok = await verifyPasswordHash(currentPassword, account.passwordHash);
    if (!ok) {
      recordFailedAttempt(roleKey);
      res.status(401).json({ code: 'INVALID_CURRENT_PASSWORD', error: '目前密碼不正確。' });
      return;
    }

    failedAttempts.delete(roleKey);
    account.passwordHash = await hashPassword(rawNewPassword);
    account.tokenVersion += 1;
    account.updatedAt = nowIso;
    await persistStoreAtomic(store);

    revokedTokens.add(token);
    if (revokedTokens.size > 1000) revokedTokens.clear();

    const session = signFleetSessionToken(account);
    res.json({
      ok: true,
      role: 'fleet',
      token: session.token,
      expiresAt: session.expiresAt,
      account: sanitizeFleetAccountSummary(account),
    });
  });

  // ===== Driver Portal Authentication & Protected Endpoints =====

  app.post('/api/driver/login', async (req, res) => {
    const body = req.body ?? {};
    const loginName = sanitizeText(body.loginName, 40);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!loginName || !password) {
      res.status(400).json({ error: '請輸入登入帳號與密碼。' });
      return;
    }

    const clientIp = getClientKey(req);
    const ipLimit = checkRateLimit(`driver-ip:${clientIp}`);
    const acctLimit = checkRateLimit(`driver:${clientIp}:${loginName.toLowerCase()}`);
    if (!ipLimit.allowed || !acctLimit.allowed) {
      const retry = Math.max(ipLimit.retryMinutes ?? 1, acctLimit.retryMinutes ?? 1);
      res.status(429).json({ error: `嘗試次數過多，請於 ${retry} 分鐘後再試。` });
      return;
    }

    const store = await ensureStoreLoaded();
    const accountIdx = store.driverAccounts.findIndex(
      (a) => a.loginNameLower === loginName.toLowerCase()
    );
    const account = accountIdx >= 0 ? store.driverAccounts[accountIdx] : null;
    if (!account || !account.enabled || !(await verifyPasswordHash(password, account.passwordHash))) {
      recordFailedAttempt(`driver:${clientIp}:${loginName.toLowerCase()}`);
      res.status(401).json({ error: '帳號或密碼不正確，或帳戶已停用。' });
      return;
    }

    failedAttempts.delete(`driver:${clientIp}:${loginName.toLowerCase()}`);
    account.lastLoginAt = new Date().toISOString();
    await persistStoreAtomic(store);

    const session = signDriverSessionToken(account);
    const profile = store.applications.find((a) => a.id === account.applicationId);
    const fleetDriver = isFleetAffiliatedDriver(profile);
    const statements = fleetDriver
      ? []
      : store.statements
          .filter((s) => s.targetType !== 'fleet' && s.applicationId === account.applicationId)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map((s) => sanitizeStatementResponse(s, store));

    res.json({
      token: session.token,
      expiresAt: session.expiresAt,
      account: sanitizeDriverAccountSummary(account),
      profile: profile ? sanitizeAdminApplication(profile, store) : null,
      statements,
    });
  });

  app.post('/api/driver/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      revokedTokens.add(token);
      if (revokedTokens.size > 1000) revokedTokens.clear();
    }
    res.json({ ok: true });
  });

  app.get('/api/driver/me', requireDriverAuth, async (_req, res) => {
    const auth = res.locals.driverAuth as { applicationId: string; loginName: string };
    const store = await ensureStoreLoaded();
    const account = store.driverAccounts.find((a) => a.applicationId === auth.applicationId);
    const profile = store.applications.find((a) => a.id === auth.applicationId);
    if (!profile) {
      res.status(404).json({ error: '找不到司機入職資料。' });
      return;
    }
    const fleetDriver = isFleetAffiliatedDriver(profile);
    const statements = fleetDriver
      ? []
      : store.statements
          .filter((s) => s.targetType !== 'fleet' && s.applicationId === auth.applicationId)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map((s) => sanitizeStatementResponse(s, store));

    res.json({
      account: sanitizeDriverAccountSummary(account),
      profile: sanitizeAdminApplication(profile, store),
      statements,
    });
  });

  app.get('/api/driver/me/id-photo', requireDriverAuth, async (_req, res) => {
    const auth = res.locals.driverAuth as { applicationId: string };
    const store = await ensureStoreLoaded();
    const profile = store.applications.find((a) => a.id === auth.applicationId);
    await sendPrivatePhoto(res, ID_PHOTOS_DIR, profile?.idPhotoFileName, '找不到身份證相片。');
  });

  app.get('/api/driver/me/bank-card-photo', requireDriverAuth, async (_req, res) => {
    const auth = res.locals.driverAuth as { applicationId: string };
    const store = await ensureStoreLoaded();
    const profile = store.applications.find((a) => a.id === auth.applicationId);
    await sendPrivatePhoto(
      res,
      BANK_CARD_PHOTOS_DIR,
      profile?.bankCardPhotoFileName,
      '找不到銀行咭相片。'
    );
  });

  app.get('/api/driver/statements', requireDriverAuth, async (_req, res) => {
    const auth = res.locals.driverAuth as { applicationId: string };
    const store = await ensureStoreLoaded();
    const profile = store.applications.find((a) => a.id === auth.applicationId);
    if (isFleetAffiliatedDriver(profile)) {
      res.status(403).json({ error: '所屬車隊的司機不設個人服務費單，單據由車隊統一提供。' });
      return;
    }
    const statements = store.statements
      .filter((s) => s.targetType !== 'fleet' && s.applicationId === auth.applicationId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((s) => sanitizeStatementResponse(s, store));
    res.json({ statements });
  });

  app.get('/api/driver/statements/:id/pdf', requireDriverAuth, async (req, res) => {
    const auth = res.locals.driverAuth as { applicationId: string };
    const id = sanitizeText(req.params.id, 64);
    const versionParam = req.query.version ? parseInt(String(req.query.version), 10) : null;
    const asAttachment = req.query.download === '1';
    const store = await ensureStoreLoaded();
    const profile = store.applications.find((a) => a.id === auth.applicationId);
    if (isFleetAffiliatedDriver(profile)) {
      res.status(403).json({ error: '所屬車隊的司機不設個人服務費單，單據由車隊統一提供。' });
      return;
    }
    const stmt = store.statements.find((s) => s.id === id);
    if (!stmt || stmt.targetType === 'fleet' || stmt.applicationId !== auth.applicationId) {
      res.status(404).json({ error: '找不到指定的服務費單。' });
      return;
    }
    const targetFile =
      versionParam && !Number.isNaN(versionParam)
        ? (stmt.fileHistory ?? []).find((f) => f.version === versionParam) ?? stmt.currentFile
        : stmt.currentFile;
    await sendPrivateDocument(res, STATEMENTS_DIR, targetFile, '找不到服務費單 PDF 檔案。', asAttachment);
  });

  app.get('/api/driver/statements/:id/payment-proof', requireDriverAuth, async (req, res) => {
    const auth = res.locals.driverAuth as { applicationId: string };
    const id = sanitizeText(req.params.id, 64);
    const asAttachment = req.query.download === '1';
    const store = await ensureStoreLoaded();
    const profile = store.applications.find((a) => a.id === auth.applicationId);
    if (isFleetAffiliatedDriver(profile)) {
      res.status(403).json({ error: '所屬車隊的司機不設個人服務費單，單據由車隊統一提供。' });
      return;
    }
    const stmt = store.statements.find((s) => s.id === id);
    if (!stmt || stmt.targetType === 'fleet' || stmt.applicationId !== auth.applicationId) {
      res.status(404).json({ error: '找不到指定的服務費單。' });
      return;
    }
    await sendPrivateDocument(
      res,
      PAYMENT_PROOFS_DIR,
      stmt.paymentProof,
      '尚未上傳過帳憑證。',
      asAttachment
    );
  });

  app.post('/api/driver/statements/:id/feedback', requireDriverAuth, async (req, res) => {
    const auth = res.locals.driverAuth as { applicationId: string };
    const id = sanitizeText(req.params.id, 64);
    const message = sanitizeText(req.body?.message, 1000);
    if (!message) {
      res.status(400).json({ error: '請輸入反饋意見或疑問內容。' });
      return;
    }

    const store = await ensureStoreLoaded();
    const profile = store.applications.find((a) => a.id === auth.applicationId);
    if (isFleetAffiliatedDriver(profile)) {
      res.status(403).json({ error: '所屬車隊的司機不設個人服務費單，單據由車隊統一提供。' });
      return;
    }
    const idx = store.statements.findIndex((s) => s.id === id);
    if (
      idx === -1 ||
      store.statements[idx].targetType === 'fleet' ||
      store.statements[idx].applicationId !== auth.applicationId
    ) {
      res.status(404).json({ error: '找不到指定的服務費單。' });
      return;
    }
    const existing = store.statements[idx];
    if (existing.status !== 'pending_confirmation' && existing.status !== 'feedback_submitted') {
      res.status(400).json({ error: '此單據已確認或已過帳，如需協助請聯絡專員。' });
      return;
    }

    const now = new Date().toISOString();
    const updated: ServiceStatementRecord = {
      ...existing,
      status: 'feedback_submitted',
      messages: [
        ...(existing.messages ?? []),
        {
          id: crypto.randomUUID(),
          role: 'driver',
          action: 'feedback',
          text: message,
          version: existing.currentVersion,
          createdAt: now,
        },
      ],
      updatedAt: now,
    };

    store.statements[idx] = updated;
    await persistStoreAtomic(store);
    res.json({ statement: sanitizeStatementResponse(updated, store) });
  });

  app.post('/api/driver/statements/:id/confirm', requireDriverAuth, async (req, res) => {
    const auth = res.locals.driverAuth as { applicationId: string };
    const id = sanitizeText(req.params.id, 64);
    const note = sanitizeText(req.body?.note, 300);

    const store = await ensureStoreLoaded();
    const profile = store.applications.find((a) => a.id === auth.applicationId);
    if (isFleetAffiliatedDriver(profile)) {
      res.status(403).json({ error: '所屬車隊的司機不設個人服務費單，單據由車隊統一提供。' });
      return;
    }
    const idx = store.statements.findIndex((s) => s.id === id);
    if (
      idx === -1 ||
      store.statements[idx].targetType === 'fleet' ||
      store.statements[idx].applicationId !== auth.applicationId
    ) {
      res.status(404).json({ error: '找不到指定的服務費單。' });
      return;
    }
    const existing = store.statements[idx];
    if (existing.status === 'confirmed_pending_payout' || existing.status === 'paid') {
      res.json({ statement: sanitizeStatementResponse(existing, store) });
      return;
    }

    const now = new Date().toISOString();
    const updated: ServiceStatementRecord = {
      ...existing,
      status: 'confirmed_pending_payout',
      messages: [
        ...(existing.messages ?? []),
        {
          id: crypto.randomUUID(),
          role: 'driver',
          action: 'confirmed',
          text: note || `司機已確認第 ${existing.currentVersion} 版服務費單無誤，等待財務過帳。`,
          version: existing.currentVersion,
          createdAt: now,
        },
      ],
      updatedAt: now,
    };

    store.statements[idx] = updated;
    await persistStoreAtomic(store);
    res.json({ statement: sanitizeStatementResponse(updated, store) });
  });

  // ===== Fleet Portal Protected Endpoints =====

  app.get('/api/fleet/me', requireFleetAuth, async (_req, res) => {
    const auth = res.locals.fleetAuth as { fleetId: string; loginName: string };
    const store = await ensureStoreLoaded();
    const account = store.fleetAccounts.find((a) => a.fleetId === auth.fleetId);
    const fleet = store.fleets.find((f) => f.id === auth.fleetId);
    if (!fleet) {
      res.status(404).json({ error: '找不到車隊資料。' });
      return;
    }
    const statements = store.statements
      .filter((s) => s.targetType === 'fleet' && s.fleetId === auth.fleetId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((s) => sanitizeStatementResponse(s, store));

    res.json({
      account: sanitizeFleetAccountSummary(account),
      fleet: sanitizeFleetResponse(fleet, store),
      statements,
    });
  });

  app.get('/api/fleet/br', requireFleetAuth, async (req, res) => {
    const auth = res.locals.fleetAuth as { fleetId: string };
    const asAttachment = req.query.download === '1';
    const store = await ensureStoreLoaded();
    const fleet = store.fleets.find((f) => f.id === auth.fleetId);
    if (!fleet) {
      res.status(404).json({ error: '找不到您的車隊資料。' });
      return;
    }
    await sendPrivateDocument(res, FLEET_BR_DIR, fleet.brDocument, '尚未上傳 BR（商業登記證）。', asAttachment);
  });

  app.get('/api/fleet/bank-proof', requireFleetAuth, async (req, res) => {
    const auth = res.locals.fleetAuth as { fleetId: string };
    const asAttachment = req.query.download === '1';
    const store = await ensureStoreLoaded();
    const fleet = store.fleets.find((f) => f.id === auth.fleetId);
    if (!fleet) {
      res.status(404).json({ error: '找不到您的車隊資料。' });
      return;
    }
    await sendPrivateDocument(
      res,
      FLEET_BANK_PROOFS_DIR,
      fleet.bankProofDocument,
      '尚未上傳銀行證明相片。',
      asAttachment
    );
  });

  app.get('/api/fleet/statements', requireFleetAuth, async (_req, res) => {
    const auth = res.locals.fleetAuth as { fleetId: string };
    const store = await ensureStoreLoaded();
    const statements = store.statements
      .filter((s) => s.targetType === 'fleet' && s.fleetId === auth.fleetId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((s) => sanitizeStatementResponse(s, store));
    res.json({ statements });
  });

  app.get('/api/fleet/statements/:id/pdf', requireFleetAuth, async (req, res) => {
    const auth = res.locals.fleetAuth as { fleetId: string };
    const id = sanitizeText(req.params.id, 64);
    const versionParam = req.query.version ? parseInt(String(req.query.version), 10) : null;
    const asAttachment = req.query.download === '1';
    const store = await ensureStoreLoaded();
    const stmt = store.statements.find((s) => s.id === id);
    if (!stmt || stmt.targetType !== 'fleet' || stmt.fleetId !== auth.fleetId) {
      res.status(404).json({ error: '找不到指定的車隊服務費單。' });
      return;
    }
    const targetFile =
      versionParam && !Number.isNaN(versionParam)
        ? (stmt.fileHistory ?? []).find((f) => f.version === versionParam) ?? stmt.currentFile
        : stmt.currentFile;
    await sendPrivateDocument(res, STATEMENTS_DIR, targetFile, '找不到服務費單 PDF 檔案。', asAttachment);
  });

  app.get('/api/fleet/statements/:id/invoice', requireFleetAuth, async (req, res) => {
    const auth = res.locals.fleetAuth as { fleetId: string };
    const id = sanitizeText(req.params.id, 64);
    const asAttachment = req.query.download === '1';
    const store = await ensureStoreLoaded();
    const stmt = store.statements.find((s) => s.id === id);
    if (!stmt || stmt.targetType !== 'fleet' || stmt.fleetId !== auth.fleetId) {
      res.status(404).json({ error: '找不到指定的車隊服務費單。' });
      return;
    }
    await sendPrivateDocument(res, INVOICES_DIR, stmt.invoice, '尚未上傳發票檔案。', asAttachment);
  });

  app.get('/api/fleet/statements/:id/payment-proof', requireFleetAuth, async (req, res) => {
    const auth = res.locals.fleetAuth as { fleetId: string };
    const id = sanitizeText(req.params.id, 64);
    const asAttachment = req.query.download === '1';
    const store = await ensureStoreLoaded();
    const stmt = store.statements.find((s) => s.id === id);
    if (!stmt || stmt.targetType !== 'fleet' || stmt.fleetId !== auth.fleetId) {
      res.status(404).json({ error: '找不到指定的車隊服務費單。' });
      return;
    }
    await sendPrivateDocument(
      res,
      PAYMENT_PROOFS_DIR,
      stmt.paymentProof,
      '尚未上傳過帳憑證。',
      asAttachment
    );
  });

  app.post('/api/fleet/statements/:id/feedback', requireFleetAuth, async (req, res) => {
    const auth = res.locals.fleetAuth as { fleetId: string };
    const id = sanitizeText(req.params.id, 64);
    const message = sanitizeText(req.body?.message, 1000);
    if (!message) {
      res.status(400).json({ error: '請輸入反饋意見或疑問內容。' });
      return;
    }

    const store = await ensureStoreLoaded();
    const idx = store.statements.findIndex((s) => s.id === id);
    if (
      idx === -1 ||
      store.statements[idx].targetType !== 'fleet' ||
      store.statements[idx].fleetId !== auth.fleetId
    ) {
      res.status(404).json({ error: '找不到指定的車隊服務費單。' });
      return;
    }
    const existing = store.statements[idx];
    if (existing.status !== 'pending_confirmation' && existing.status !== 'feedback_submitted') {
      res.status(400).json({ error: '此單據已確認或已過帳，如需協助請聯絡專員。' });
      return;
    }

    const now = new Date().toISOString();
    const updated: ServiceStatementRecord = {
      ...existing,
      status: 'feedback_submitted',
      messages: [
        ...(existing.messages ?? []),
        {
          id: crypto.randomUUID(),
          role: 'fleet',
          action: 'feedback',
          text: message,
          version: existing.currentVersion,
          createdAt: now,
        },
      ],
      updatedAt: now,
    };

    store.statements[idx] = updated;
    await persistStoreAtomic(store);
    res.json({ statement: sanitizeStatementResponse(updated, store) });
  });

  app.post('/api/fleet/statements/:id/confirm', requireFleetAuth, async (req, res) => {
    const auth = res.locals.fleetAuth as { fleetId: string };
    const id = sanitizeText(req.params.id, 64);
    const note = sanitizeText(req.body?.note, 300);

    const store = await ensureStoreLoaded();
    const idx = store.statements.findIndex((s) => s.id === id);
    if (
      idx === -1 ||
      store.statements[idx].targetType !== 'fleet' ||
      store.statements[idx].fleetId !== auth.fleetId
    ) {
      res.status(404).json({ error: '找不到指定的車隊服務費單。' });
      return;
    }
    const existing = store.statements[idx];
    if (
      existing.status === 'confirmed_pending_invoice' ||
      existing.status === 'invoice_uploaded_pending_payout' ||
      existing.status === 'paid'
    ) {
      res.json({ statement: sanitizeStatementResponse(existing, store) });
      return;
    }

    const now = new Date().toISOString();
    const updated: ServiceStatementRecord = {
      ...existing,
      status: 'confirmed_pending_invoice',
      messages: [
        ...(existing.messages ?? []),
        {
          id: crypto.randomUUID(),
          role: 'fleet',
          action: 'confirmed',
          text: note || `車隊已確認第 ${existing.currentVersion} 版服務費單無誤，請上傳發票以安排過帳。`,
          version: existing.currentVersion,
          createdAt: now,
        },
      ],
      updatedAt: now,
    };

    store.statements[idx] = updated;
    await persistStoreAtomic(store);
    res.json({ statement: sanitizeStatementResponse(updated, store) });
  });

  app.post(
    '/api/fleet/statements/:id/invoice',
    requireFleetAuth,
    invoiceJsonParser,
    async (req, res) => {
      const auth = res.locals.fleetAuth as { fleetId: string };
      const id = sanitizeText(req.params.id, 64);
      const body = req.body ?? {};
      const invoiceRemark = sanitizeText(body.remark, 400);

      const store = await ensureStoreLoaded();
      const idx = store.statements.findIndex((s) => s.id === id);
      if (
        idx === -1 ||
        store.statements[idx].targetType !== 'fleet' ||
        store.statements[idx].fleetId !== auth.fleetId
      ) {
        res.status(404).json({ error: '找不到指定的車隊服務費單。' });
        return;
      }
      const existing = store.statements[idx];
      if (
        existing.status !== 'confirmed_pending_invoice' &&
        existing.status !== 'invoice_uploaded_pending_payout'
      ) {
        res.status(400).json({ error: '請先確認服務費單無誤後再上傳發票；已過帳單據無法更改發票。' });
        return;
      }

      const decoded = validateAndDecodeProofFile(body.fileDataUrl, MAX_INVOICE_BYTES);
      if (!decoded) {
        res.status(400).json({ error: '發票必須為有效的 PDF、JPG、PNG 或 WebP 檔案，上限 10 MB。' });
        return;
      }

      const storedFileName = await savePrivateDocumentFile(INVOICES_DIR, decoded.buffer, decoded.ext);
      const now = new Date().toISOString();
      const fallbackName = `${id}_invoice.${decoded.ext}`;
      const originalName = sanitizeOriginalFileName(body.fileName, fallbackName);
      const invoiceRecord: StatementFileRecord = {
        storedFileName,
        originalName,
        mimeType: decoded.mimeType,
        sizeBytes: decoded.buffer.length,
        uploadedAt: now,
      };
      const obsoleteInvoice = existing.invoice?.storedFileName;
      const isReplace = Boolean(obsoleteInvoice);

      const updated: ServiceStatementRecord = {
        ...existing,
        status: 'invoice_uploaded_pending_payout',
        invoice: invoiceRecord,
        invoiceRemark,
        messages: [
          ...(existing.messages ?? []),
          {
            id: crypto.randomUUID(),
            role: 'fleet',
            action: 'invoice_uploaded',
            text:
              invoiceRemark ||
              (isReplace
                ? `車隊已更新發票（${originalName}），等待財務核對過帳。`
                : `車隊已上傳發票（${originalName}），等待財務核對過帳。`),
            createdAt: now,
          },
        ],
        updatedAt: now,
      };

      try {
        store.statements[idx] = updated;
        await persistStoreAtomic(store);
      } catch (err) {
        store.statements[idx] = existing;
        await deletePrivatePhotoFile(INVOICES_DIR, storedFileName);
        throw err;
      }
      if (obsoleteInvoice) {
        await deletePrivatePhotoFile(INVOICES_DIR, obsoleteInvoice);
      }

      res.json({ statement: sanitizeStatementResponse(updated, store) });
    }
  );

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
