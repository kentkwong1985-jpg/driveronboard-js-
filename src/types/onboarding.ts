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
  Van: '客貨車／市區散件',
  '5.5噸': '中型貨車／卡板批發',
  '9噸': '大型貨車／幹線調撥',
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
  driverAccount?: DriverAccountSummary | null;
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

export interface DriverAccountSummary {
  applicationId: string;
  loginName: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export type FleetStatus = 'pending_review' | 'needs_info' | 'approved' | 'suspended';

export const FLEET_STATUS_ORDER: FleetStatus[] = [
  'pending_review',
  'needs_info',
  'approved',
  'suspended',
];

export const FLEET_STATUS_LABELS: Record<FleetStatus, string> = {
  pending_review: '待專員審核',
  needs_info: '需補件／核對',
  approved: '已核准',
  suspended: '已停用',
};

export interface FleetAccountSummary {
  fleetId: string;
  loginName: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export type FleetPaymentMethod = 'cheque' | 'bank_transfer';

export const FLEET_PAYMENT_METHOD_LABELS: Record<FleetPaymentMethod, string> = {
  cheque: '支票',
  bank_transfer: '銀行過帳',
};

export interface FleetApplication {
  id: string;
  companyName: string;
  shortName: string;
  contactName: string;
  phone: string;
  paymentMethod?: FleetPaymentMethod;
  bankName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  brDocument?: StatementFileMeta | null;
  bankProofDocument?: StatementFileMeta | null;
  status: FleetStatus;
  specialistNote: string;
  createdAt: string;
  updatedAt: string;
  fleetAccount?: FleetAccountSummary | null;
}

export interface SubmitFleetPayload {
  companyName: string;
  shortName: string;
  contactName: string;
  phone: string;
  paymentMethod: FleetPaymentMethod;
  bankName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  brFileName?: string;
  brFileDataUrl?: string;
  bankProofFileName?: string;
  bankProofFileDataUrl?: string;
}

export type PortalRole = 'driver' | 'fleet';

export type StatementTargetType = 'driver' | 'fleet';

export type StatementStatus =
  | 'pending_confirmation'
  | 'feedback_submitted'
  | 'confirmed_pending_payout'
  | 'confirmed_pending_invoice'
  | 'invoice_uploaded_pending_payout'
  | 'paid';

export const STATEMENT_STATUS_ORDER: StatementStatus[] = [
  'pending_confirmation',
  'feedback_submitted',
  'confirmed_pending_payout',
  'confirmed_pending_invoice',
  'invoice_uploaded_pending_payout',
  'paid',
];

export const DRIVER_STATEMENT_STATUS_ORDER: StatementStatus[] = [
  'pending_confirmation',
  'feedback_submitted',
  'confirmed_pending_payout',
  'paid',
];

export const FLEET_STATEMENT_STATUS_ORDER: StatementStatus[] = [
  'pending_confirmation',
  'feedback_submitted',
  'confirmed_pending_invoice',
  'invoice_uploaded_pending_payout',
  'paid',
];

export const STATEMENT_STATUS_LABELS: Record<StatementStatus, string> = {
  pending_confirmation: '待確認',
  feedback_submitted: '有反饋待回覆',
  confirmed_pending_payout: '已確認待過帳',
  confirmed_pending_invoice: '已確認待上傳發票',
  invoice_uploaded_pending_payout: '已上傳發票待過帳',
  paid: '已過帳',
};

export type StatementMessageAction =
  | 'uploaded'
  | 'feedback'
  | 'replied'
  | 'pdf_updated'
  | 'confirmed'
  | 'invoice_uploaded'
  | 'paid';

export interface StatementMessage {
  id: string;
  role: 'driver' | 'fleet' | 'finance';
  action: StatementMessageAction;
  text: string;
  version?: number;
  createdAt: string;
}

export interface StatementFileMeta {
  version?: number;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface ServiceStatement {
  id: string;
  targetType: StatementTargetType;
  applicationId: string;
  driverName: string;
  licensePlate: string;
  fleetId?: string;
  fleetCompanyName?: string;
  fleetShortName?: string;
  periodTitle: string;
  amount: string;
  remark: string;
  status: StatementStatus;
  currentVersion: number;
  currentFile: StatementFileMeta;
  fileHistory: StatementFileMeta[];
  invoice?: StatementFileMeta | null;
  invoiceRemark?: string;
  paymentProof?: StatementFileMeta | null;
  paymentDate?: string;
  paymentRemark?: string;
  messages: StatementMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface EmailNotificationConfig {
  enabled: boolean;
  recipients: string[];
}

export type AppView = 'onboard' | 'status' | 'driver' | 'guide' | 'admin';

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
