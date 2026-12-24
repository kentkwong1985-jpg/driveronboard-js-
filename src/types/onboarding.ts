export const COMPANY_NAME = '忠迅物流有限公司';
export const COMPANY_LOGO_SRC = '/assets/aistudio/JS_Logistics_Logo_52417113.jpeg';
export const PDD_REGISTER_ENTRY_IMG_SRC =
  '/assets/aistudio/9783e6c75b1f604b0810e27f0cec2562_5a8d531f.jpg';
export const PDD_REGISTER_FORM_IMG_SRC =
  '/assets/aistudio/1af6b994c2aab5e419cbb0c4a2882e79_547db8e7.jpg';
export const PDD_HOME_IMG_SRC = '/assets/aistudio/031fa4009b1c2816b1ece2029d31aeac_35006d53.jpg';
export const UID_EXAMPLE_IMG_SRC = '/assets/aistudio/______UID_e80675a6.jpg';

export const HKZM_APP_DOWNLOAD_URL =
  'https://express.bascglb.com/upload//app/96ec6f166806acc3b779151c35ee9573.apk';

export const THIRD_APP_DEFAULT_DOWNLOAD_URL =
  'http://kd.hyuusoft.com/dowloadapk.html?url=https://hyuu.oss-cn-shenzhen.aliyuncs.com/apk/guoji.apk';

export type VehicleType = 'Van' | '5.5噸' | '9噸';

export const VEHICLE_TYPES: VehicleType[] = ['Van', '5.5噸', '9噸'];

export const VEHICLE_DESCRIPTIONS: Record<VehicleType, string> = {
  Van: '輕型客貨車／麵包車（市區散件、小體積急件）',
  '5.5噸': '5.5噸貨車（中型倉配、標準卡板與批發線）',
  '9噸': '9噸貨車（大型幹線調撥、高載重配送線）',
};

export type ApplicationStatus =
  | 'pending_review'
  | 'uid_issue'
  | 'ready_to_provision'
  | 'completed';

export const STATUS_LABELS: Record<ApplicationStatus, string> = {
  pending_review: '待專員審核',
  uid_issue: '需補件／核對',
  ready_to_provision: '已核對待開戶',
  completed: '已開通完成',
};

export const STATUS_ORDER: ApplicationStatus[] = [
  'pending_review',
  'uid_issue',
  'ready_to_provision',
  'completed',
];

export type AffiliationType = 'personal' | 'company' | 'fleet';

export const AFFILIATION_TYPES: readonly AffiliationType[] = ['personal', 'company', 'fleet'];

export const AFFILIATION_LABELS: Record<AffiliationType, string> = {
  personal: '個人',
  company: '公司車',
  fleet: '車隊',
};

export function inferAffiliationType(app: {
  affiliationType?: AffiliationType;
  fleetName?: string;
}): AffiliationType {
  if (app.affiliationType) return app.affiliationType;
  if (app.fleetName === '個人') return 'personal';
  if (app.fleetName === '公司車') return 'company';
  return 'fleet';
}

export type SettlementMethod = 'cheque' | 'bank_transfer' | 'fleet_managed';

export const SETTLEMENT_LABELS: Record<SettlementMethod, string> = {
  cheque: '現金票',
  bank_transfer: '銀行過帳',
  fleet_managed: '由車隊統一結算',
};

export interface DistrictGroup {
  region: string;
  districts: readonly string[];
}

export const HK_DISTRICT_GROUPS: readonly DistrictGroup[] = [
  {
    region: '香港島',
    districts: ['中西區', '灣仔區', '東區', '南區'],
  },
  {
    region: '九龍',
    districts: ['油尖旺區', '深水埗區', '九龍城區', '黃大仙區', '觀塘區'],
  },
  {
    region: '新界',
    districts: [
      '葵青區',
      '荃灣區',
      '屯門區',
      '元朗區',
      '北區',
      '大埔區',
      '沙田區',
      '西貢區',
      '離島區',
    ],
  },
];

export const HK_DISTRICTS: readonly string[] = HK_DISTRICT_GROUPS.flatMap((g) => g.districts);

export interface DriverApplication {
  id: string;
  createdAt: string;
  updatedAt: string;
  driverName: string;
  phone: string;
  secondaryPhone?: string;
  licensePlate: string;
  affiliationType?: AffiliationType;
  fleetName: string;
  settlementMethod?: SettlementMethod;
  bankName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  hasBankCardPhoto?: boolean;
  idNumber?: string;
  hasIdPhoto?: boolean;
  familiarDistricts?: string[];
  assignedDistricts?: string[];
  vehicleType: VehicleType;
  emailOrPhoneConfirmed: boolean;
  pddUid: string;
  hkzmAppDownloadedConfirmed: boolean;
  thirdAppConfirmed: boolean;
  status: ApplicationStatus;
  hkzmAccount: string;
  hkzmTempPassword: string;
  thirdAppAccount: string;
  thirdAppTempPassword: string;
  specialistNote: string;
}

export interface SubmitApplicationPayload {
  driverName: string;
  phone: string;
  secondaryPhone: string;
  licensePlate: string;
  affiliationType: AffiliationType;
  fleetName: string;
  settlementMethod: SettlementMethod;
  bankName: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankCardPhotoDataUrl?: string;
  idNumber: string;
  idPhotoDataUrl: string;
  familiarDistricts: string[];
  vehicleType: VehicleType;
  emailOrPhoneConfirmed: boolean;
  pddUid: string;
  hkzmAppDownloadedConfirmed: boolean;
  thirdAppConfirmed: boolean;
}

export interface UpdateDriverProfilePayload {
  driverName: string;
  phone: string;
  secondaryPhone: string;
  licensePlate: string;
  affiliationType: AffiliationType;
  fleetName: string;
  settlementMethod: SettlementMethod;
  bankName: string;
  bankAccountName: string;
  bankAccountNumber: string;
  idNumber: string;
  familiarDistricts: string[];
  vehicleType: VehicleType;
  emailOrPhoneConfirmed: boolean;
  pddUid: string;
  hkzmAppDownloadedConfirmed: boolean;
  thirdAppConfirmed: boolean;
  idPhotoDataUrl?: string;
  removeIdPhoto?: boolean;
  bankCardPhotoDataUrl?: string;
  removeBankCardPhoto?: boolean;
}

export interface ManagedAppConfig {
  enabled: boolean;
  visibleToDrivers?: boolean;
  name: string;
  downloadHint: string;
  downloadUrl: string;
  reminder: string;
}

export type SecondAppConfig = ManagedAppConfig;
export type ThirdAppConfig = ManagedAppConfig;

export function isAppVisibleToDrivers(config: ManagedAppConfig): boolean {
  return config.enabled && config.visibleToDrivers !== false;
}

export interface EmailNotificationConfig {
  enabled: boolean;
  recipients: string[];
}

export type AppView = 'onboard' | 'status' | 'guide' | 'admin';

/**
 * Validates external download URLs to ensure only http/https schemes are rendered in links.
 */
export function getSafeHttpUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}
