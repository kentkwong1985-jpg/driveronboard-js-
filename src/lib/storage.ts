import {
  COMPANY_NAME,
  DriverApplication,
  HKZM_APP_DOWNLOAD_URL,
  isAppVisibleToDrivers,
  SecondAppConfig,
  STATUS_LABELS,
  THIRD_APP_DEFAULT_DOWNLOAD_URL,
  ThirdAppConfig,
} from '../types/onboarding';

export const DEFAULT_SECOND_APP_CONFIG: SecondAppConfig = {
  enabled: true,
  name: '港珠澳快運 App（Android APK）',
  downloadHint:
    '下載後請允許瀏覽器「安裝未知應用程式」以完成安裝；登入帳號將由我司後台配置後發送。',
  downloadUrl: HKZM_APP_DOWNLOAD_URL,
  reminder: '我已下載並安裝「港珠澳快運 App」，等待專員開通後提供帳號',
};

export const DEFAULT_THIRD_APP_CONFIG: ThirdAppConfig = {
  enabled: true,
  visibleToDrivers: true,
  name: '第 3 個指定 App（國際配送端）',
  downloadHint:
    '請點擊下方連結下載並安裝 Android APK，安裝完成後等待忠迅物流有限公司於後台開通帳戶並提供登入資料。',
  downloadUrl: THIRD_APP_DEFAULT_DOWNLOAD_URL,
  reminder: '我已下載並安裝此 App，了解需由忠迅物流有限公司開通帳戶後提供登入資料。',
};

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function buildDriverSubmissionSummary(
  app: DriverApplication,
  secondAppConfig: SecondAppConfig = DEFAULT_SECOND_APP_CONFIG,
  thirdAppConfig: ThirdAppConfig = DEFAULT_THIRD_APP_CONFIG
): string {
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
  ];
  if (secondAppConfig.enabled) {
    lines.push(`${secondAppConfig.name}：${app.hkzmAppDownloadedConfirmed ? '已下載安裝' : '待下載'}`);
  }
  if (isAppVisibleToDrivers(thirdAppConfig)) {
    lines.push(`${thirdAppConfig.name}：${app.thirdAppConfirmed ? '已下載安裝' : '待下載'}`);
  }
  return lines.join('\n');
}

export function buildAccountReadyMessage(
  app: DriverApplication,
  secondAppConfig: SecondAppConfig,
  thirdAppConfig: ThirdAppConfig
): string {
  const lines = [
    `【${COMPANY_NAME}】配送 App 帳號已開通通知`,
    `${app.driverName} 師傅您好！您的入職資料（案件：${app.id}，車牌：${app.licensePlate}／${app.vehicleType}）已完成開戶配置：`,
  ];

  let sectionIdx = 1;
  const numerals = ['①', '②', '③'];

  if (secondAppConfig.enabled) {
    lines.push(
      '',
      `${numerals[sectionIdx - 1] ?? `${sectionIdx}.`} ${secondAppConfig.name}`,
      ...(secondAppConfig.downloadUrl ? [`下載連結：${secondAppConfig.downloadUrl}`] : []),
      `登入帳號：${app.hkzmAccount || '（請填寫帳號）'}`,
      `初始密碼／指示：${app.hkzmTempPassword || '（請填寫初始密碼）'}`,
      `綁定拼多多 UID：${app.pddUid}`
    );
    sectionIdx += 1;
  }

  if (isAppVisibleToDrivers(thirdAppConfig)) {
    lines.push(
      '',
      `${numerals[sectionIdx - 1] ?? `${sectionIdx}.`} ${thirdAppConfig.name}`,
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
