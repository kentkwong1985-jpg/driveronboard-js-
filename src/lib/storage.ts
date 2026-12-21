import {
  COMPANY_NAME,
  DriverApplication,
  HKZM_APP_DOWNLOAD_URL,
  STATUS_LABELS,
  THIRD_APP_DEFAULT_DOWNLOAD_URL,
  ThirdAppConfig,
} from '../types/onboarding';

const APPLICATIONS_STORAGE_KEY = 'zhongxun_driver_applications_v2';
const THIRD_APP_CONFIG_KEY = 'zhongxun_third_app_config_v2';

export const DEFAULT_THIRD_APP_CONFIG: ThirdAppConfig = {
  enabled: true,
  name: '第 3 個指定 App（國際配送端）',
  downloadHint:
    '請點擊下方連結下載並安裝 Android APK，安裝完成後等待忠迅物流有限公司於後台開通帳戶並提供登入資料。',
  downloadUrl: THIRD_APP_DEFAULT_DOWNLOAD_URL,
  reminder: '我已下載並安裝此 App，了解需由忠迅物流有限公司開通帳戶後提供登入資料。',
};

export function createSeedApplications(): DriverApplication[] {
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
      specialistNote: 'UID 與車輛資料齊全，可直接於後台開通港珠澳快運及第 3 個 App 帳戶。',
    },
    {
      id: 'ZX-20261220-002',
      createdAt: '2026-12-20T08:40:00+08:00',
      updatedAt: '2026-12-20T08:44:00+08:00',
      driverName: '黃家明',
      phone: '9345 6789',
      licensePlate: 'TX 4109',
      fleetName: '港聯物流車隊',
      vehicleType: '5.5噸',
      emailOrPhoneConfirmed: true,
      pddUid: '208341905',
      hkzmAppDownloadedConfirmed: true,
      thirdAppConfirmed: true,
      status: 'uid_issue',
      hkzmAccount: '',
      hkzmTempPassword: '',
      thirdAppAccount: '',
      thirdAppTempPassword: '',
      specialistNote: '後台查詢不到此 UID，請司機重新在設置頁按「復製」確認後回傳。',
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
      specialistNote: '已完成港珠澳快運與第 3 個 App 開戶並通知司機。',
    },
    {
      id: 'ZX-20261219-015',
      createdAt: '2026-12-19T14:15:00+08:00',
      updatedAt: '2026-12-19T14:15:00+08:00',
      driverName: '林耀文',
      phone: '5510 9921',
      licensePlate: 'UB 2048',
      fleetName: '獨立個體司機',
      vehicleType: 'Van',
      emailOrPhoneConfirmed: true,
      pddUid: '215009382',
      hkzmAppDownloadedConfirmed: true,
      thirdAppConfirmed: true,
      status: 'pending_review',
      hkzmAccount: '',
      hkzmTempPassword: '',
      thirdAppAccount: '',
      thirdAppTempPassword: '',
      specialistNote: '',
    },
    {
      id: 'ZX-20261218-009',
      createdAt: '2026-12-18T11:30:00+08:00',
      updatedAt: '2026-12-18T12:05:00+08:00',
      driverName: '張國榮',
      phone: '9778 2145',
      licensePlate: 'YW 3390',
      fleetName: '駿業貨運',
      vehicleType: '5.5噸',
      emailOrPhoneConfirmed: true,
      pddUid: '176440812',
      hkzmAppDownloadedConfirmed: true,
      thirdAppConfirmed: true,
      status: 'completed',
      hkzmAccount: 'ZX_YW3390',
      hkzmTempPassword: 'Zx@3390Init（首次登入請修改密碼）',
      thirdAppAccount: 'gj_yw3390',
      thirdAppTempPassword: 'Gj@3390（首次登入請修改密碼）',
      specialistNote: '提醒司機安裝最新 APK 版本後登入。',
    },
  ];
}

export function loadApplications(): DriverApplication[] {
  try {
    const raw = localStorage.getItem(APPLICATIONS_STORAGE_KEY);
    if (!raw) {
      const seeded = createSeedApplications();
      saveApplications(seeded);
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return createSeedApplications();
    return parsed as DriverApplication[];
  } catch {
    return createSeedApplications();
  }
}

export function saveApplications(apps: DriverApplication[]): { ok: boolean; error?: string } {
  try {
    localStorage.setItem(APPLICATIONS_STORAGE_KEY, JSON.stringify(apps));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: '本機暫存空間已滿，建議刪除部分舊案件或匯出備份。',
    };
  }
}

export function loadThirdAppConfig(): ThirdAppConfig {
  try {
    const raw = localStorage.getItem(THIRD_APP_CONFIG_KEY);
    if (!raw) return DEFAULT_THIRD_APP_CONFIG;
    return { ...DEFAULT_THIRD_APP_CONFIG, ...(JSON.parse(raw) as Partial<ThirdAppConfig>) };
  } catch {
    return DEFAULT_THIRD_APP_CONFIG;
  }
}

export function saveThirdAppConfig(config: ThirdAppConfig): void {
  try {
    localStorage.setItem(THIRD_APP_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore storage quota errors for tiny config
  }
}

export function generateCaseId(existing: DriverApplication[]): string {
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

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function buildDriverSubmissionSummary(app: DriverApplication): string {
  const lines = [
    `【${COMPANY_NAME}】司機入職資料登記`,
    `案件編號：${app.id}`,
    `司機姓名：${app.driverName}`,
    `聯絡電話：${app.phone}`,
    `車牌號碼：${app.licensePlate}`,
    `車隊名字：${app.fleetName}`,
    `車輛類型：${app.vehicleType}`,
    `拼多多商家版 UID：${app.pddUid}`,
    `電郵／號碼確認：已確認使用未註冊過的新號碼`,
    `港珠澳快運 App：${app.hkzmAppDownloadedConfirmed ? '已下載安裝' : '待下載'}`,
    `第 3 個指定 App：${app.thirdAppConfirmed ? '已下載安裝' : '待下載'}`,
  ];
  return lines.join('\n');
}

export function buildAccountReadyMessage(
  app: DriverApplication,
  thirdAppConfig: ThirdAppConfig
): string {
  const lines = [
    `【${COMPANY_NAME}】配送 App 帳號已開通通知`,
    `${app.driverName} 師傅您好！您的入職資料（案件：${app.id}，車牌：${app.licensePlate}／${app.vehicleType}）已完成開戶配置：`,
    '',
    `① 港珠澳快運 App`,
    `下載連結：${HKZM_APP_DOWNLOAD_URL}`,
    `登入帳號：${app.hkzmAccount || '（請填寫帳號）'}`,
    `初始密碼／指示：${app.hkzmTempPassword || '（請填寫初始密碼）'}`,
    `綁定拼多多 UID：${app.pddUid}`,
  ];

  if (thirdAppConfig.enabled) {
    lines.push(
      '',
      `② ${thirdAppConfig.name}`,
      ...(thirdAppConfig.downloadUrl ? [`下載連結：${thirdAppConfig.downloadUrl}`] : []),
      `登入帳號：${app.thirdAppAccount || '（請填寫帳號）'}`,
      `初始密碼／指示：${app.thirdAppTempPassword || '（請填寫初始密碼）'}`
    );
  }

  lines.push('', '提醒：首次登入後請立即修改密碼，如有疑問請直接回覆聯絡招攬專員。');
  return lines.join('\n');
}

export function exportApplicationsCsv(apps: DriverApplication[]): void {
  const headers = [
    '案件編號',
    '提交時間',
    '狀態',
    '司機姓名',
    '聯絡電話',
    '車牌',
    '車隊名字',
    '車輛類型',
    '拼多多UID',
    '港珠澳快運帳號',
    '第3個App帳號',
    '專員備註',
  ];

  const escapeCsv = (value: string) => `"${(value ?? '').replace(/"/g, '""')}"`;

  const rows = apps.map((app) => [
    app.id,
    formatDateTime(app.createdAt),
    STATUS_LABELS[app.status],
    app.driverName,
    app.phone,
    app.licensePlate,
    app.fleetName,
    app.vehicleType,
    app.pddUid,
    app.hkzmAccount,
    app.thirdAppAccount,
    app.specialistNote,
  ]);

  const csvContent = '\uFEFF' + [headers, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `忠迅物流_司機入職清單_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.left = '-9999px';
      document.body.appendChild(area);
      area.focus();
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}

export async function readFromClipboard(): Promise<string | null> {
  try {
    if (!navigator.clipboard || !navigator.clipboard.readText) return null;
    const text = await navigator.clipboard.readText();
    return text ?? '';
  } catch {
    return null;
  }
}
