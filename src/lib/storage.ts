import * as XLSX from 'xlsx';
import {
  AFFILIATION_LABELS,
  COMPANY_NAME,
  DriverApplication,
  HKZM_APP_DOWNLOAD_URL,
  isAppVisibleToDrivers,
  SecondAppConfig,
  SETTLEMENT_LABELS,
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
  const affiliation = app.affiliationType ?? (app.fleetName === '個人' ? 'personal' : 'fleet');
  const settlementLabel = app.settlementMethod
    ? SETTLEMENT_LABELS[app.settlementMethod]
    : affiliation === 'fleet'
      ? SETTLEMENT_LABELS.fleet_managed
      : '未指定';

  const lines = [
    `【${COMPANY_NAME}】司機入職資料登記`,
    `案件編號：${app.id}`,
    `司機姓名：${app.driverName}`,
    `主要聯絡號碼：${app.phone}`,
    ...(app.secondaryPhone ? [`副聯絡號碼：${app.secondaryPhone}`] : []),
    `車牌號碼：${app.licensePlate}`,
    `所屬類別：${AFFILIATION_LABELS[affiliation]}${affiliation === 'fleet' && app.fleetName ? `（${app.fleetName}）` : ''}`,
    `車輛類型：${app.vehicleType}`,
    ...(app.familiarDistricts && app.familiarDistricts.length > 0
      ? [`熟悉的行政區：${app.familiarDistricts.join('、')}`]
      : []),
    `結算方式：${settlementLabel}`,
    ...(app.settlementMethod === 'bank_transfer' && app.bankName
      ? [`過帳銀行：${app.bankName}（${app.bankAccountName || ''}）`]
      : []),
    ...(app.settlementMethod === 'bank_transfer'
      ? [`銀行咭相片：${app.hasBankCardPhoto ? '已上傳' : '未上傳'}`]
      : []),
    ...(app.idNumber ? [`身份證號碼：${app.idNumber}`] : []),
    `身份證相片：${app.hasIdPhoto ? '已上傳' : '未上傳'}`,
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

const EXPORT_HEADERS = [
  '案件編號',
  '提交時間',
  '狀態',
  '司機姓名',
  '主要聯絡號碼',
  '副聯絡號碼',
  '車牌',
  '個人／車隊',
  '車隊名字',
  '車輛類型',
  '熟悉的行政區',
  '現時負責行政區',
  '服務費結算方式',
  '銀行名稱',
  '戶口名稱',
  '戶口號碼',
  '銀行咭相片',
  '身份證號碼',
  '身份證相片',
  '拼多多UID',
  '港珠澳快運帳號',
  '第3個App帳號',
  '專員備註',
];

function neutralizeSpreadsheetCell(value: string): string {
  const str = value ?? '';
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

function buildExportRows(apps: DriverApplication[]): string[][] {
  return apps.map((app) => {
    const affiliation = app.affiliationType ?? (app.fleetName === '個人' ? 'personal' : 'fleet');
    const settlement = app.settlementMethod
      ? SETTLEMENT_LABELS[app.settlementMethod]
      : affiliation === 'fleet'
        ? SETTLEMENT_LABELS.fleet_managed
        : '';

    return [
      app.id,
      formatDateTime(app.createdAt),
      STATUS_LABELS[app.status],
      app.driverName,
      app.phone,
      app.secondaryPhone ?? '',
      app.licensePlate,
      AFFILIATION_LABELS[affiliation],
      app.fleetName,
      app.vehicleType,
      (app.familiarDistricts ?? []).join('、'),
      (app.assignedDistricts ?? []).join('、'),
      settlement,
      app.bankName ?? '',
      app.bankAccountName ?? '',
      app.bankAccountNumber ?? '',
      app.settlementMethod === 'bank_transfer'
        ? app.hasBankCardPhoto
          ? '已上傳'
          : '未上傳'
        : '',
      app.idNumber ?? '',
      app.hasIdPhoto ? '已上傳' : '未上傳',
      app.pddUid,
      app.hkzmAccount,
      app.thirdAppAccount,
      app.specialistNote,
    ];
  });
}

export function exportApplicationsCsv(apps: DriverApplication[]): void {
  const rows = buildExportRows(apps);
  const escapeCsv = (value: string) => {
    const neutralized = neutralizeSpreadsheetCell(value);
    return `"${neutralized.replace(/"/g, '""')}"`;
  };

  const csvContent =
    '\uFEFF' + [EXPORT_HEADERS, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\n');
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

export function exportApplicationsExcel(apps: DriverApplication[]): void {
  const rows = buildExportRows(apps).map((row) => row.map(neutralizeSpreadsheetCell));
  const aoa = [EXPORT_HEADERS, ...rows];
  const worksheet = XLSX.utils.aoa_to_sheet(aoa);

  // Force every cell to string type so phone numbers, UIDs, and bank accounts never lose leading zeros or trigger formulas.
  const range = XLSX.utils.decode_range(worksheet['!ref'] || 'A1');
  for (let r = range.s.r; r <= range.e.r; r += 1) {
    for (let c = range.s.c; c <= range.e.c; c += 1) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = worksheet[addr];
      if (cell) {
        cell.t = 's';
      }
    }
  }

  // Reasonable column widths for readability (Traditional Chinese chars count roughly double width).
  const visualLen = (text: string) =>
    Array.from(text).reduce((sum, ch) => sum + (ch.charCodeAt(0) > 127 ? 2 : 1), 0);

  worksheet['!cols'] = EXPORT_HEADERS.map((header, colIdx) => {
    const maxLen = rows.reduce(
      (max, row) => Math.max(max, visualLen(row[colIdx] ?? '')),
      visualLen(header)
    );
    return { wch: Math.min(48, Math.max(12, maxLen + 2)) };
  });

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, '司機入職清單');
  XLSX.writeFile(workbook, `忠迅物流_司機入職清單_${new Date().toISOString().slice(0, 10)}.xlsx`);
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
