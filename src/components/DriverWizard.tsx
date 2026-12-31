import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  ClipboardPaste,
  Download,
  ExternalLink,
  IdCard,
  MapPin,
  Smartphone,
  Trash2,
  Truck,
  Upload,
} from 'lucide-react';
import { ChangeEvent, useRef, useState } from 'react';
import DistrictMultiSelect from './DistrictMultiSelect';
import {
  CompressedImageResult,
  compressImageToUnder1Mb,
  formatFileSize,
} from '../lib/imageCompress';
import {
  buildDriverSubmissionSummary,
  copyToClipboard,
  readFromClipboard,
} from '../lib/storage';
import {
  AFFILIATION_LABELS,
  AFFILIATION_TYPES,
  AffiliationType,
  COMPANY_LOGO_SRC,
  COMPANY_NAME,
  DriverApplication,
  getSafeHttpUrl,
  isAppVisibleToDrivers,
  PDD_HOME_IMG_SRC,
  PDD_REGISTER_ENTRY_IMG_SRC,
  PDD_REGISTER_FORM_IMG_SRC,
  SecondAppConfig,
  SETTLEMENT_LABELS,
  SettlementMethod,
  SubmitApplicationPayload,
  ThirdAppConfig,
  UID_EXAMPLE_IMG_SRC,
  VEHICLE_DESCRIPTIONS,
  VEHICLE_TYPES,
  VehicleType,
} from '../types/onboarding';

interface DriverWizardProps {
  secondAppConfig: SecondAppConfig;
  thirdAppConfig: ThirdAppConfig;
  onSubmitApplication: (payload: SubmitApplicationPayload) => Promise<DriverApplication | null>;
  onGoToStatus: (query: string) => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

type StepNumber = 1 | 2 | 3 | 4;

const STEPS: { number: StepNumber; short: string }[] = [
  { number: 1, short: '註冊商家版' },
  { number: 2, short: '貼上 UID' },
  { number: 3, short: '下載與資料' },
  { number: 4, short: '核對送出' },
];

export default function DriverWizard({
  secondAppConfig,
  thirdAppConfig,
  onSubmitApplication,
  onGoToStatus,
  onNotify,
}: DriverWizardProps) {
  const [step, setStep] = useState<StepNumber>(1);
  const [submittedApp, setSubmittedApp] = useState<DriverApplication | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Step 1 state
  const [emailOrPhoneConfirmed, setEmailOrPhoneConfirmed] = useState(false);
  const [step1Error, setStep1Error] = useState('');

  // Step 2 state (copy-paste only, no screenshot upload)
  const [pddUid, setPddUid] = useState('');
  const [step2Error, setStep2Error] = useState('');
  const [zoomedImg, setZoomedImg] = useState<{ src: string; title: string } | null>(null);

  // Step 3 state
  const [driverName, setDriverName] = useState('');
  const [phone, setPhone] = useState('');
  const [secondaryPhone, setSecondaryPhone] = useState('');
  const [licensePlate, setLicensePlate] = useState('');
  const [affiliationType, setAffiliationType] = useState<AffiliationType>('personal');
  const [fleetName, setFleetName] = useState('');
  const [settlementMethod, setSettlementMethod] = useState<SettlementMethod>('cheque');
  const [bankName, setBankName] = useState('');
  const [bankAccountName, setBankAccountName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankCardPhoto, setBankCardPhoto] = useState<CompressedImageResult | null>(null);
  const [compressingBankPhoto, setCompressingBankPhoto] = useState(false);
  const bankCardInputRef = useRef<HTMLInputElement | null>(null);
  const [idNumber, setIdNumber] = useState('');
  const [idPhoto, setIdPhoto] = useState<CompressedImageResult | null>(null);
  const [compressingPhoto, setCompressingPhoto] = useState(false);
  const idPhotoInputRef = useRef<HTMLInputElement | null>(null);

  const [vehicleType, setVehicleType] = useState<VehicleType>('Van');
  const [familiarDistricts, setFamiliarDistricts] = useState<string[]>([]);
  const [hkzmAppDownloadedConfirmed, setHkzmAppDownloadedConfirmed] = useState(false);
  const [thirdAppConfirmed, setThirdAppConfirmed] = useState(false);
  const [step3Errors, setStep3Errors] = useState<Record<string, string>>({});

  const showThirdApp = isAppVisibleToDrivers(thirdAppConfig);
  const safeSecondAppUrl = getSafeHttpUrl(secondAppConfig.downloadUrl);
  const safeThirdAppUrl = getSafeHttpUrl(thirdAppConfig.downloadUrl);
  const totalAppCount =
    1 + (secondAppConfig.enabled ? 1 : 0) + (showThirdApp ? 1 : 0);

  const handlePasteUid = async () => {
    const raw = await readFromClipboard();
    if (raw === null) {
      onNotify('請在輸入框長按並選擇「貼上」。', 'info');
      return;
    }
    const digits = raw.replace(/\D+/g, '');
    if (!digits) {
      onNotify('未偵測到純數字 UID，請先按「復製」。', 'info');
      return;
    }
    setPddUid(digits);
    setStep2Error('');
    onNotify(`已貼上 UID：${digits}`, 'success');
  };

  const handleCopyLink = async (label: string, url: string) => {
    const ok = await copyToClipboard(url);
    onNotify(ok ? `已複製${label}下載連結` : '複製失敗，請手動選取。', ok ? 'success' : 'error');
  };

  const handleIdPhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressingPhoto(true);
    setStep3Errors((prev) => ({ ...prev, idPhoto: '' }));
    try {
      const compressed = await compressImageToUnder1Mb(file);
      setIdPhoto(compressed);
      onNotify(`身份證相片已自動壓縮至 ${formatFileSize(compressed.compressedBytes)}`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '處理相片失敗，請重新選擇圖片。';
      setStep3Errors((prev) => ({ ...prev, idPhoto: msg }));
      onNotify(msg, 'error');
    } finally {
      setCompressingPhoto(false);
      if (idPhotoInputRef.current) idPhotoInputRef.current.value = '';
    }
  };

  const handleBankCardPhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressingBankPhoto(true);
    setStep3Errors((prev) => ({ ...prev, bankCardPhoto: '' }));
    try {
      const compressed = await compressImageToUnder1Mb(file);
      setBankCardPhoto(compressed);
      onNotify(`銀行咭相片已自動壓縮至 ${formatFileSize(compressed.compressedBytes)}`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '處理相片失敗，請重新選擇圖片。';
      setStep3Errors((prev) => ({ ...prev, bankCardPhoto: msg }));
      onNotify(msg, 'error');
    } finally {
      setCompressingBankPhoto(false);
      if (bankCardInputRef.current) bankCardInputRef.current.value = '';
    }
  };

  const handleStep1Next = () => {
    if (!emailOrPhoneConfirmed) {
      setStep1Error('請先勾選確認已用新號碼註冊。');
      return;
    }
    setStep1Error('');
    setStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStep2Next = () => {
    const cleanUid = pddUid.replace(/\D+/g, '');
    if (!cleanUid || cleanUid.length < 5) {
      setStep2Error('請輸入正確的純數字 UID（至少 5 位）。');
      return;
    }
    setPddUid(cleanUid);
    setStep2Error('');
    setStep(3);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStep3Next = () => {
    const errors: Record<string, string> = {};
    if (!driverName.trim()) errors.driverName = '請輸入姓名。';
    if (!phone.trim() || phone.replace(/\D+/g, '').length < 8) {
      errors.phone = '請輸入有效電話號碼。';
    }
    if (secondaryPhone.trim() && secondaryPhone.replace(/\D+/g, '').length < 8) {
      errors.secondaryPhone = '格式不正確，不用請留空。';
    }
    if (!licensePlate.trim()) errors.licensePlate = '請輸入車牌號碼。';
    if (affiliationType === 'fleet' && !fleetName.trim()) {
      errors.fleetName = '請輸入車隊名稱。';
    }
    if (affiliationType !== 'fleet') {
      if (settlementMethod !== 'cheque' && settlementMethod !== 'bank_transfer') {
        errors.settlementMethod = '請選擇結算方式。';
      }
      if (settlementMethod === 'bank_transfer') {
        if (!bankName.trim()) errors.bankName = '請輸入銀行名稱。';
        if (!bankAccountName.trim()) errors.bankAccountName = '請輸入戶口名稱。';
        if (!bankAccountNumber.trim()) errors.bankAccountNumber = '請輸入戶口號碼。';
        if (!bankCardPhoto) {
          errors.bankCardPhoto = '請上傳銀行咭相片。';
        }
      }
    }
    if (!idNumber.trim() || idNumber.trim().replace(/[^A-Za-z0-9]/g, '').length < 6) {
      errors.idNumber = '請輸入有效身份證號碼。';
    }
    if (!idPhoto) {
      errors.idPhoto = '請上傳身份證相片。';
    }
    if (secondAppConfig.enabled && !hkzmAppDownloadedConfirmed) {
      errors.hkzmApp = `請勾選確認已安裝「${secondAppConfig.name}」。`;
    }
    if (showThirdApp && !thirdAppConfirmed) {
      errors.thirdApp = `請勾選確認已安裝「${thirdAppConfig.name}」。`;
    }
    setStep3Errors(errors);
    if (Object.keys(errors).length > 0) return;

    setStep(4);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleFinalSubmit = async () => {
    if (isSubmitting || !idPhoto) return;
    setIsSubmitting(true);
    try {
      const cleanUid = pddUid.replace(/\D+/g, '');
      const effectiveSettlement: SettlementMethod =
        affiliationType === 'fleet' ? 'fleet_managed' : settlementMethod;
      const created = await onSubmitApplication({
        driverName: driverName.trim(),
        phone: phone.trim(),
        secondaryPhone: secondaryPhone.trim(),
        licensePlate: licensePlate.trim().toUpperCase(),
        affiliationType,
        fleetName:
          affiliationType === 'personal'
            ? '個人'
            : affiliationType === 'company'
              ? '公司車'
              : fleetName.trim(),
        settlementMethod: effectiveSettlement,
        bankName:
          affiliationType !== 'fleet' && effectiveSettlement === 'bank_transfer'
            ? bankName.trim()
            : '',
        bankAccountName:
          affiliationType !== 'fleet' && effectiveSettlement === 'bank_transfer'
            ? bankAccountName.trim()
            : '',
        bankAccountNumber:
          affiliationType !== 'fleet' && effectiveSettlement === 'bank_transfer'
            ? bankAccountNumber.trim()
            : '',
        bankCardPhotoDataUrl:
          affiliationType !== 'fleet' && effectiveSettlement === 'bank_transfer' && bankCardPhoto
            ? bankCardPhoto.dataUrl
            : undefined,
        idNumber: idNumber.trim().toUpperCase(),
        idPhotoDataUrl: idPhoto.dataUrl,
        familiarDistricts,
        vehicleType,
        emailOrPhoneConfirmed,
        pddUid: cleanUid,
        hkzmAppDownloadedConfirmed: secondAppConfig.enabled ? hkzmAppDownloadedConfirmed : false,
        thirdAppConfirmed: showThirdApp ? thirdAppConfirmed : false,
      });

      if (created) {
        setSubmittedApp(created);
        onNotify(`登記已送出，案件編號：${created.id}`, 'success');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetWizard = () => {
    setSubmittedApp(null);
    setStep(1);
    setEmailOrPhoneConfirmed(false);
    setStep1Error('');
    setPddUid('');
    setStep2Error('');
    setDriverName('');
    setPhone('');
    setSecondaryPhone('');
    setLicensePlate('');
    setAffiliationType('personal');
    setFleetName('');
    setSettlementMethod('cheque');
    setBankName('');
    setBankAccountName('');
    setBankAccountNumber('');
    setBankCardPhoto(null);
    setIdNumber('');
    setIdPhoto(null);
    setVehicleType('Van');
    setFamiliarDistricts([]);
    setHkzmAppDownloadedConfirmed(false);
    setThirdAppConfirmed(false);
    setStep3Errors({});
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCopySummary = async (app: DriverApplication) => {
    const ok = await copyToClipboard(
      buildDriverSubmissionSummary(app, secondAppConfig, thirdAppConfig)
    );
    onNotify(
      ok ? '已複製入職摘要，可直接貼到 WhatsApp 傳給招攬專員。' : '複製失敗，請手動選取文字複製。',
      ok ? 'success' : 'error'
    );
  };

  if (submittedApp) {
    return (
      <section className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:px-8 animate-subtle-rise">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-10">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#F0FDF4] text-[#15803D]">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[#15803D]">登記成功</p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#0F2D59]">
                已收到您的入職資料
              </h1>
              <p className="mt-2 text-sm text-slate-600">
                專員核對後會開通帳號，並透過 WhatsApp 通知。
              </p>
            </div>
          </div>

          <div className="mt-6 grid gap-4 rounded-xl border border-slate-200 bg-[#F8FAFC] p-5 sm:grid-cols-2">
            <div>
              <p className="text-xs font-medium text-slate-500">案件編號</p>
              <p className="mt-1 font-mono text-xl font-semibold text-[#0F2D59] tabular-nums">
                {submittedApp.id}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">拼多多 UID</p>
              <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
                {submittedApp.pddUid}
              </p>
            </div>
            <div className="border-t border-slate-200 pt-4 text-sm text-slate-700 sm:col-span-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>{submittedApp.driverName}</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="font-mono tabular-nums">{submittedApp.phone}</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="font-mono font-semibold tabular-nums">{submittedApp.licensePlate}</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span>{submittedApp.vehicleType}</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span>{submittedApp.fleetName}</span>
              </div>
            </div>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            {secondAppConfig.enabled && safeSecondAppUrl && (
              <a
                href={safeSecondAppUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-4 w-4 text-[#0057C2]" />
                下載{secondAppConfig.name}
              </a>
            )}
            {showThirdApp && safeThirdAppUrl && (
              <a
                href={safeThirdAppUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-4 w-4 text-[#0057C2]" />
                下載{thirdAppConfig.name}
              </a>
            )}
          </div>

          <div className="mt-6 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] p-4 text-sm text-[#9A3412]">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#EA580C]" />
              <p className="leading-relaxed">
                請複製下方摘要經 WhatsApp 傳給專員，或以編號／車牌查詢進度。
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => handleCopySummary(submittedApp)}
              className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-lg bg-[#0057C2] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#00449E] cursor-pointer"
            >
              <ClipboardCopy className="h-4 w-4" />
              複製 WhatsApp 摘要
            </button>
            <button
              type="button"
              onClick={() => onGoToStatus(submittedApp.id)}
              className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 cursor-pointer"
            >
              查詢進度
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-5 text-center">
            <button
              type="button"
              onClick={handleResetWizard}
              className="text-sm font-medium text-slate-500 underline-offset-4 hover:text-slate-800 hover:underline cursor-pointer"
            >
              登記另一位司機
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Compact Header */}
      <div className="mb-6 flex flex-col gap-3 border-b border-slate-200 pb-5 md:flex-row md:items-end md:justify-between">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-slate-500">
            {COMPANY_NAME} · 司機入職
          </p>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-[#0F2D59] sm:text-3xl [text-wrap:balance]">
            4 步完成司機入職登記
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            安裝 {totalAppCount} 款 App，完成註冊並填寫資料。
          </p>
        </div>

        <div className="flex items-center gap-3 text-sm text-slate-600 shrink-0">
          <span className="font-mono text-2xl font-semibold text-[#0057C2] tabular-nums">
            0{step}
          </span>
          <span aria-hidden="true" className="text-slate-300">/</span>
          <span className="font-mono text-sm text-slate-500 tabular-nums">04</span>
          <span className="text-slate-500">{STEPS[step - 1].short}</span>
        </div>
      </div>

      {/* Horizontal Step Rail */}
      <ol className="mb-8 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3" aria-label="入職步驟進度">
        {STEPS.map((item) => {
          const isCurrent = step === item.number;
          const isDone = step > item.number;
          const canJump = item.number < step;
          return (
            <li key={item.number}>
              <button
                type="button"
                disabled={!canJump}
                onClick={() => canJump && setStep(item.number)}
                className={`flex min-h-[48px] w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                  isCurrent
                    ? 'border-[#0057C2] bg-[#EFF6FF] text-[#0F2D59]'
                    : isDone
                      ? 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 cursor-pointer'
                      : 'border-slate-200 bg-slate-50/70 text-slate-400 cursor-default'
                }`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-semibold tabular-nums ${
                    isCurrent
                      ? 'bg-[#0057C2] text-white'
                      : isDone
                        ? 'bg-[#15803D] text-white'
                        : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {isDone ? <Check className="h-3.5 w-3.5" /> : item.number}
                </span>
                <span className="truncate text-xs font-semibold sm:text-sm">{item.short}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {/* Main 2-column split */}
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* Left: Active Step */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-8 animate-subtle-rise" key={step}>
          {/* STEP 1 */}
          {step === 1 && (
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0057C2]">
                <Smartphone className="h-4 w-4" />
                <span>第 1 款必裝 App</span>
              </div>
              <h2 className="mt-1.5 text-xl font-bold text-[#0F2D59]">
                註冊「拼多多商家版」
              </h2>

              {/* Critical Alert Box */}
              <div className="mt-4 rounded-xl border border-[#FDBA74] bg-[#FFF7ED] p-4">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#EA580C]" />
                  <div>
                    <h3 className="text-sm font-bold text-[#9A3412]">
                      必須使用未註冊過的新號碼
                    </h3>
                    <p className="mt-1 text-sm text-[#9A3412]">
                      曾註冊商家版的電郵／手機號無法綁定，請改用新號碼。
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5">
                  <p className="text-xs font-medium text-slate-500">iOS</p>
                  <p className="mt-0.5 text-sm font-semibold text-slate-900">App Store 搜尋「拼多多商家版」</p>
                  <p className="mt-1 text-xs text-slate-600">開發者：上海寻梦信息技术有限公司</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5">
                  <p className="text-xs font-medium text-slate-500">Android</p>
                  <p className="mt-0.5 text-sm font-semibold text-slate-900">官網或應用市場下載</p>
                  <a
                    href="https://mms.pinduoduo.com/"
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-[#0057C2] hover:underline"
                  >
                    官方入口
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>

              <div className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="text-sm font-bold text-[#0F2D59]">
                  請選「集運賬號註冊」
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  勿按「一键快速开店」或微信登入。
                </p>

                <div className="mt-3.5 grid gap-3.5 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0F2D59]">圖 1：點「集運賬號註冊」</span>
                      <button
                        type="button"
                        onClick={() =>
                          setZoomedImg({
                            src: PDD_REGISTER_ENTRY_IMG_SRC,
                            title: '圖 1：點「登录」下方的「集運賬號註冊」',
                          })
                        }
                        className="text-xs font-medium text-[#0057C2] hover:underline whitespace-nowrap cursor-pointer"
                      >
                        放大
                      </button>
                    </div>
                    <img
                      src={PDD_REGISTER_ENTRY_IMG_SRC}
                      alt="拼多多商家版起始頁面，於登录按鈕下方點選「集運賬號註冊」"
                      referrerPolicy="no-referrer"
                      onClick={() =>
                        setZoomedImg({
                          src: PDD_REGISTER_ENTRY_IMG_SRC,
                          title: '圖 1：點「登录」下方的「集運賬號註冊」',
                        })
                      }
                      className="mx-auto h-64 w-full cursor-zoom-in rounded-lg border border-slate-200 bg-white object-contain"
                    />
                    <p className="mt-2 text-xs text-slate-600">
                      按「登录」下方的藍字。
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0F2D59]">圖 2：填資料註冊</span>
                      <button
                        type="button"
                        onClick={() =>
                          setZoomedImg({
                            src: PDD_REGISTER_FORM_IMG_SRC,
                            title: '圖 2：填手機、密碼與驗證碼後按「立即註冊」',
                          })
                        }
                        className="text-xs font-medium text-[#0057C2] hover:underline whitespace-nowrap cursor-pointer"
                      >
                        放大
                      </button>
                    </div>
                    <img
                      src={PDD_REGISTER_FORM_IMG_SRC}
                      alt="拼多多商家版集運賬號註冊表單：選擇00852區號、輸入手機號、登錄密碼、確認密碼與驗證碼"
                      referrerPolicy="no-referrer"
                      onClick={() =>
                        setZoomedImg({
                          src: PDD_REGISTER_FORM_IMG_SRC,
                          title: '圖 2：填手機、密碼與驗證碼後按「立即註冊」',
                        })
                      }
                      className="mx-auto h-64 w-full cursor-zoom-in rounded-lg border border-slate-200 bg-white object-contain"
                    />
                    <p className="mt-2 text-xs text-slate-600">
                      選區號 <span className="font-mono font-semibold text-slate-800">00852</span>，填手機、密碼與驗證碼。
                    </p>
                  </div>
                </div>
              </div>

              <label
                htmlFor="confirm-fresh-account"
                className={`mt-5 flex min-h-[52px] cursor-pointer items-center gap-3 rounded-xl border p-4 transition-colors ${
                  emailOrPhoneConfirmed
                    ? 'border-[#0057C2] bg-[#EFF6FF]'
                    : 'border-slate-300 bg-white hover:bg-slate-50'
                }`}
              >
                <input
                  id="confirm-fresh-account"
                  type="checkbox"
                  checked={emailOrPhoneConfirmed}
                  onChange={(e) => {
                    setEmailOrPhoneConfirmed(e.target.checked);
                    if (e.target.checked) setStep1Error('');
                  }}
                  className="h-5 w-5 shrink-0 rounded border-slate-300 accent-[#0057C2]"
                />
                <span className="text-sm font-medium text-slate-900">
                  已透過「集運賬號註冊」，且使用未註冊過的新號碼
                </span>
              </label>

              {step1Error && (
                <p role="alert" className="mt-2.5 text-sm font-medium text-[#C2410C]">
                  {step1Error}
                </p>
              )}

              <div className="mt-6 flex justify-end">
                <button
                  type="button"
                  onClick={handleStep1Next}
                  className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#0057C2] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#00449E] sm:w-auto cursor-pointer"
                >
                  下一步：貼上 UID
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 2 — Two-Screenshot Guide + Direct Copy-Paste UID */}
          {step === 2 && (
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0057C2]">
                <ClipboardPaste className="h-4 w-4" />
                <span>免上傳截圖</span>
              </div>
              <h2 className="mt-1.5 text-xl font-bold text-[#0F2D59]">
                複製貼上帳戶 UID
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">
                跟隨下圖複製純數字 UID，回來貼上即可。
              </p>

              {/* Two-step visual screenshots */}
              <div className="mt-5 grid gap-3.5 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0F2D59]">圖 1：右上角「設置」</span>
                    <button
                      type="button"
                      onClick={() =>
                        setZoomedImg({
                          src: PDD_HOME_IMG_SRC,
                          title: '圖 1：按右上角齒輪「設置」',
                        })
                      }
                      className="text-xs font-medium text-[#0057C2] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      放大
                    </button>
                  </div>
                  <img
                    src={PDD_HOME_IMG_SRC}
                    alt="拼多多商家版首頁，右上角有齒輪「設置」圖示"
                    referrerPolicy="no-referrer"
                    onClick={() =>
                      setZoomedImg({
                        src: PDD_HOME_IMG_SRC,
                        title: '圖 1：按右上角齒輪「設置」',
                      })
                    }
                    className="mx-auto h-60 w-full cursor-zoom-in rounded-lg border border-slate-200 bg-white object-contain"
                  />
                  <p className="mt-2 text-xs text-slate-600">
                    點右上角齒輪圖示。
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0F2D59]">圖 2：複製 UID</span>
                    <button
                      type="button"
                      onClick={() =>
                        setZoomedImg({
                          src: UID_EXAMPLE_IMG_SRC,
                          title: '圖 2：按帳戶 UID 旁「復製」',
                        })
                      }
                      className="text-xs font-medium text-[#0057C2] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      放大
                    </button>
                  </div>
                  <img
                    src={UID_EXAMPLE_IMG_SRC}
                    alt="拼多多商家版設置頁面，帳戶 UID 194655701 右側有「復製」按鈕"
                    referrerPolicy="no-referrer"
                    onClick={() =>
                      setZoomedImg({
                        src: UID_EXAMPLE_IMG_SRC,
                        title: '圖 2：按帳戶 UID 旁「復製」',
                      })
                    }
                    className="mx-auto h-60 w-full cursor-zoom-in rounded-lg border border-slate-200 bg-white object-contain"
                  />
                  <p className="mt-2 text-xs text-slate-600">
                    按 UID 旁「復製」（例：<span className="font-mono font-semibold text-[#0F2D59] tabular-nums">194655701</span>）。
                  </p>
                </div>
              </div>

              {/* Copy-paste UID input */}
              <div className="mt-5">
                <label htmlFor="pdd-uid-input" className="block text-sm font-semibold text-slate-900">
                  帳戶 UID（純數字）*
                </label>
                <div className="mt-2 flex flex-col gap-2.5 sm:flex-row">
                  <input
                    id="pdd-uid-input"
                    type="text"
                    inputMode="numeric"
                    placeholder="按「一鍵貼上」或長按貼上"
                    value={pddUid}
                    onChange={(e) => {
                      setPddUid(e.target.value.replace(/\D+/g, ''));
                      setStep2Error('');
                    }}
                    className="h-12 flex-1 rounded-lg border border-slate-300 bg-white px-4 font-mono text-lg tracking-wide text-slate-900 placeholder:font-sans placeholder:text-sm placeholder:tracking-normal placeholder:text-slate-400 focus:border-[#0057C2] tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={handlePasteUid}
                    className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-lg border border-[#0057C2] bg-[#EFF6FF] px-5 text-sm font-semibold text-[#0057C2] transition-colors hover:bg-[#DBEAFE] cursor-pointer"
                  >
                    <ClipboardPaste className="h-4 w-4" />
                    一鍵貼上
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  自動只保留數字，請核對無誤。
                </p>

                {step2Error && (
                  <p role="alert" className="mt-2 text-sm font-medium text-[#C2410C]">
                    {step2Error}
                  </p>
                )}
              </div>

              <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                  上一步
                </button>
                <button
                  type="button"
                  onClick={handleStep2Next}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-[#0057C2] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#00449E] cursor-pointer"
                >
                  下一步：下載與填資料
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3 — Download App 2 & App 3 + Vehicle Info */}
          {step === 3 && (
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0057C2]">
                <Truck className="h-4 w-4" />
                <span>下載與填資料</span>
              </div>
              <h2 className="mt-1.5 text-xl font-bold text-[#0F2D59]">
                安裝指定 App 並填寫資料
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">
                帳號由公司後台開通，請先下載安裝。
              </p>

              {/* App 2 Download Card */}
              {secondAppConfig.enabled && (
                <div className="mt-5 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-xs font-semibold text-[#0057C2]">第 2 款必裝 App</p>
                      <h3 className="mt-0.5 text-base font-bold text-[#0F2D59]">{secondAppConfig.name}</h3>
                      <p className="mt-1 text-xs text-slate-600">
                        {secondAppConfig.downloadHint}
                      </p>
                    </div>
                    {safeSecondAppUrl && (
                      <div className="flex flex-wrap gap-2 shrink-0">
                        <a
                          href={safeSecondAppUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#0057C2] px-4 text-xs font-semibold text-white hover:bg-[#00449E] whitespace-nowrap"
                        >
                          <Download className="h-3.5 w-3.5" />
                          下載
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopyLink(secondAppConfig.name, safeSecondAppUrl)}
                          className="inline-flex h-10 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                        >
                          <ClipboardCopy className="h-3.5 w-3.5" />
                          複製連結
                        </button>
                      </div>
                    )}
                  </div>
                  <label
                    htmlFor="confirm-hkzm-app"
                    className="mt-3 flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2"
                  >
                    <input
                      id="confirm-hkzm-app"
                      type="checkbox"
                      checked={hkzmAppDownloadedConfirmed}
                      onChange={(e) => {
                        setHkzmAppDownloadedConfirmed(e.target.checked);
                        setStep3Errors((prev) => ({ ...prev, hkzmApp: '' }));
                      }}
                      className="h-5 w-5 shrink-0 accent-[#0057C2]"
                    />
                    <span className="text-xs font-medium text-slate-800 sm:text-sm">
                      {secondAppConfig.reminder}
                    </span>
                  </label>
                  {step3Errors.hkzmApp && (
                    <p className="mt-2 text-xs font-medium text-[#C2410C]">{step3Errors.hkzmApp}</p>
                  )}
                </div>
              )}

              {/* App 3 Download Card */}
              {showThirdApp && (
                <div className="mt-3.5 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-xs font-semibold text-[#0057C2]">第 3 款必裝 App</p>
                      <h3 className="mt-0.5 text-base font-bold text-[#0F2D59]">{thirdAppConfig.name}</h3>
                      <p className="mt-1 text-xs text-slate-600">
                        {thirdAppConfig.downloadHint}
                      </p>
                    </div>
                    {safeThirdAppUrl && (
                      <div className="flex flex-wrap gap-2 shrink-0">
                        <a
                          href={safeThirdAppUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#0F2D59] px-4 text-xs font-semibold text-white hover:bg-[#1E3A6D] whitespace-nowrap"
                        >
                          <Download className="h-3.5 w-3.5" />
                          下載
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopyLink(thirdAppConfig.name, safeThirdAppUrl)}
                          className="inline-flex h-10 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                        >
                          <ClipboardCopy className="h-3.5 w-3.5" />
                          複製連結
                        </button>
                      </div>
                    )}
                  </div>
                  <label
                    htmlFor="confirm-third-app"
                    className="mt-3.5 flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2.5"
                  >
                    <input
                      id="confirm-third-app"
                      type="checkbox"
                      checked={thirdAppConfirmed}
                      onChange={(e) => {
                        setThirdAppConfirmed(e.target.checked);
                        setStep3Errors((prev) => ({ ...prev, thirdApp: '' }));
                      }}
                      className="h-5 w-5 shrink-0 accent-[#0057C2]"
                    />
                    <span className="text-xs font-medium text-slate-800 sm:text-sm">
                      {thirdAppConfig.reminder}
                    </span>
                  </label>
                  {step3Errors.thirdApp && (
                    <p className="mt-2 text-xs font-medium text-[#C2410C]">{step3Errors.thirdApp}</p>
                  )}
                </div>
              )}

              {/* Driver & Vehicle Form */}
              <div className="mt-6 border-t border-slate-200 pt-5">
                <h3 className="text-base font-bold text-[#0F2D59]">基本資料</h3>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="driver-name" className="block text-sm font-semibold text-slate-900">
                      姓名 *
                    </label>
                    <input
                      id="driver-name"
                      type="text"
                      placeholder="陳大文"
                      value={driverName}
                      onChange={(e) => {
                        setDriverName(e.target.value);
                        setStep3Errors((prev) => ({ ...prev, driverName: '' }));
                      }}
                      className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
                    />
                    {step3Errors.driverName && (
                      <p className="mt-1 text-xs font-medium text-[#C2410C]">{step3Errors.driverName}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="license-plate" className="block text-sm font-semibold text-slate-900">
                      車牌號碼 *
                    </label>
                    <input
                      id="license-plate"
                      type="text"
                      placeholder="VG 8821"
                      value={licensePlate}
                      onChange={(e) => {
                        setLicensePlate(e.target.value.toUpperCase());
                        setStep3Errors((prev) => ({ ...prev, licensePlate: '' }));
                      }}
                      className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-sm uppercase text-slate-900 placeholder:font-sans placeholder:normal-case placeholder:text-slate-400 focus:border-[#0057C2] tabular-nums"
                    />
                    {step3Errors.licensePlate && (
                      <p className="mt-1 text-xs font-medium text-[#C2410C]">{step3Errors.licensePlate}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="driver-phone" className="block text-sm font-semibold text-slate-900">
                      主要聯絡號碼 *
                    </label>
                    <input
                      id="driver-phone"
                      type="tel"
                      placeholder="9123 4567（WhatsApp）"
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        setStep3Errors((prev) => ({ ...prev, phone: '' }));
                      }}
                      className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#0057C2] tabular-nums"
                    />
                    {step3Errors.phone && (
                      <p className="mt-1 text-xs font-medium text-[#C2410C]">{step3Errors.phone}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="driver-secondary-phone" className="block text-sm font-semibold text-slate-900">
                      副聯絡號碼（選填）
                    </label>
                    <input
                      id="driver-secondary-phone"
                      type="tel"
                      placeholder="備用電話"
                      value={secondaryPhone}
                      onChange={(e) => {
                        setSecondaryPhone(e.target.value);
                        setStep3Errors((prev) => ({ ...prev, secondaryPhone: '' }));
                      }}
                      className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#0057C2] tabular-nums"
                    />
                    {step3Errors.secondaryPhone && (
                      <p className="mt-1 text-xs font-medium text-[#C2410C]">{step3Errors.secondaryPhone}</p>
                    )}
                  </div>
                </div>

                {/* Personal / Company / Fleet selector */}
                <div className="mt-5">
                  <p className="text-sm font-semibold text-slate-900">所屬類別 *</p>
                  <div className="mt-2.5 grid grid-cols-3 gap-2.5 sm:gap-3">
                    {AFFILIATION_TYPES.map((type) => {
                      const selected = affiliationType === type;
                      return (
                        <button
                          key={type}
                          type="button"
                          onClick={() => {
                            setAffiliationType(type);
                            if (type !== 'fleet' && settlementMethod === 'fleet_managed') {
                              setSettlementMethod('cheque');
                            }
                            setStep3Errors((prev) => ({
                              ...prev,
                              fleetName: '',
                              settlementMethod: '',
                              bankName: '',
                              bankAccountName: '',
                              bankAccountNumber: '',
                            }));
                          }}
                          className={`flex h-12 items-center justify-center rounded-xl border px-4 text-sm font-semibold transition-colors cursor-pointer ${
                            selected
                              ? 'border-[#0057C2] bg-[#EFF6FF] text-[#0057C2]'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {AFFILIATION_LABELS[type]}
                        </button>
                      );
                    })}
                  </div>

                  {affiliationType === 'fleet' && (
                    <div className="mt-4">
                      <label htmlFor="fleet-name" className="block text-sm font-semibold text-slate-900">
                        所屬車隊簡稱 *
                      </label>
                      <input
                        id="fleet-name"
                        type="text"
                        placeholder="請手動輸入所屬車隊簡稱"
                        value={fleetName}
                        onChange={(e) => {
                          setFleetName(e.target.value);
                          setStep3Errors((prev) => ({ ...prev, fleetName: '' }));
                        }}
                        className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
                      />
                      {step3Errors.fleetName && (
                        <p className="mt-1 text-xs font-medium text-[#C2410C]">{step3Errors.fleetName}</p>
                      )}
                      <p className="mt-1.5 text-xs text-slate-500">
                        服務費單由所屬車隊統一提供。
                      </p>
                    </div>
                  )}

                  {affiliationType !== 'fleet' && (
                    <div className="mt-4 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                      <p className="text-sm font-semibold text-[#0F2D59]">結算方式 *</p>
                      <div className="mt-2.5 grid grid-cols-2 gap-3">
                        {(['cheque', 'bank_transfer'] as const).map((method) => {
                          const selected = settlementMethod === method;
                          return (
                            <button
                              key={method}
                              type="button"
                              onClick={() => {
                                setSettlementMethod(method);
                                setStep3Errors((prev) => ({
                                  ...prev,
                                  settlementMethod: '',
                                  bankName: '',
                                  bankAccountName: '',
                                  bankAccountNumber: '',
                                }));
                              }}
                              className={`flex h-11 items-center justify-center rounded-lg border px-4 text-sm font-semibold transition-colors cursor-pointer ${
                                selected
                                  ? 'border-[#0057C2] bg-[#EFF6FF] text-[#0057C2]'
                                  : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                              }`}
                            >
                              {SETTLEMENT_LABELS[method]}
                            </button>
                          );
                        })}
                      </div>
                      {step3Errors.settlementMethod && (
                        <p className="mt-2 text-xs font-medium text-[#C2410C]">
                          {step3Errors.settlementMethod}
                        </p>
                      )}

                      {settlementMethod === 'bank_transfer' && (
                        <div className="mt-4 grid gap-4 sm:grid-cols-2">
                          <div>
                            <label htmlFor="bank-name" className="block text-xs font-semibold text-slate-900">
                              銀行名稱 *
                            </label>
                            <input
                              id="bank-name"
                              type="text"
                              placeholder="例如：匯豐銀行 / 中銀香港"
                              value={bankName}
                              onChange={(e) => {
                                setBankName(e.target.value);
                                setStep3Errors((prev) => ({ ...prev, bankName: '' }));
                              }}
                              className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
                            />
                            {step3Errors.bankName && (
                              <p className="mt-1 text-xs font-medium text-[#C2410C]">{step3Errors.bankName}</p>
                            )}
                          </div>

                          <div>
                            <label htmlFor="bank-account-name" className="block text-xs font-semibold text-slate-900">
                              戶口名稱 *
                            </label>
                            <input
                              id="bank-account-name"
                              type="text"
                              placeholder="CHAN TAI MAN"
                              value={bankAccountName}
                              onChange={(e) => {
                                setBankAccountName(e.target.value);
                                setStep3Errors((prev) => ({ ...prev, bankAccountName: '' }));
                              }}
                              className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
                            />
                            {step3Errors.bankAccountName && (
                              <p className="mt-1 text-xs font-medium text-[#C2410C]">
                                {step3Errors.bankAccountName}
                              </p>
                            )}
                          </div>

                          <div className="sm:col-span-2">
                            <label htmlFor="bank-account-number" className="block text-xs font-semibold text-slate-900">
                              戶口號碼 *
                            </label>
                            <input
                              id="bank-account-number"
                              type="text"
                              inputMode="text"
                              placeholder="123-456789-001"
                              value={bankAccountNumber}
                              onChange={(e) => {
                                setBankAccountNumber(e.target.value);
                                setStep3Errors((prev) => ({ ...prev, bankAccountNumber: '' }));
                              }}
                              className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#0057C2] tabular-nums"
                            />
                            {step3Errors.bankAccountNumber && (
                              <p className="mt-1 text-xs font-medium text-[#C2410C]">
                                {step3Errors.bankAccountNumber}
                              </p>
                            )}
                          </div>

                          <div className="sm:col-span-2">
                            <p className="text-xs font-semibold text-slate-900">
                              銀行咭相片 *
                            </p>
                            <input
                              ref={bankCardInputRef}
                              type="file"
                              accept="image/*"
                              onChange={(e) => void handleBankCardPhotoChange(e)}
                              className="sr-only"
                              id="bank-card-photo-input"
                            />

                            {!bankCardPhoto ? (
                              <label
                                htmlFor="bank-card-photo-input"
                                className="mt-1.5 flex min-h-[104px] cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-4 py-4 text-center transition-colors hover:border-[#0057C2] hover:bg-[#EFF6FF]/60"
                              >
                                <Upload className="h-5 w-5 text-[#0057C2]" />
                                <span className="mt-1.5 text-sm font-semibold text-slate-900">
                                  {compressingBankPhoto
                                    ? '壓縮中…'
                                    : '上傳銀行咭相片'}
                                </span>
                                <span className="mt-0.5 text-xs text-slate-500">
                                  需清楚顯示姓名及號碼（自動壓縮至 1 MB 內）
                                </span>
                              </label>
                            ) : (
                              <div className="mt-1.5 rounded-xl border border-slate-200 bg-white p-3.5">
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                                  <img
                                    src={bankCardPhoto.dataUrl}
                                    alt="已上傳的銀行咭相片預覽"
                                    onClick={() =>
                                      setZoomedImg({
                                        src: bankCardPhoto.dataUrl,
                                        title: '銀行咭相片預覽',
                                      })
                                    }
                                    className="h-24 w-full cursor-zoom-in rounded-lg border border-slate-200 bg-slate-50 object-contain sm:w-40"
                                  />
                                  <div className="min-w-0 flex-1 space-y-1">
                                    <p className="text-sm font-semibold text-[#15803D]">
                                      已壓縮就緒
                                    </p>
                                    <p className="font-mono text-xs text-slate-600 tabular-nums">
                                      {formatFileSize(bankCardPhoto.originalBytes)} →{' '}
                                      {formatFileSize(bankCardPhoto.compressedBytes)}
                                    </p>
                                    <div className="flex flex-wrap gap-2 pt-1.5">
                                      <label
                                        htmlFor="bank-card-photo-input"
                                        className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                      >
                                        重新選擇
                                      </label>
                                      <button
                                        type="button"
                                        onClick={() => setBankCardPhoto(null)}
                                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-[#C2410C] hover:bg-[#FFF7ED] cursor-pointer"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                        移除
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            )}

                            {step3Errors.bankCardPhoto && (
                              <p className="mt-1.5 text-xs font-medium text-[#C2410C]">
                                {step3Errors.bankCardPhoto}
                              </p>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Vehicle type selector */}
                <div className="mt-5">
                  <p className="text-sm font-semibold text-slate-900">車輛類型 *</p>
                  <div className="mt-2.5 grid gap-3 sm:grid-cols-3">
                    {VEHICLE_TYPES.map((type) => {
                      const selected = vehicleType === type;
                      return (
                        <button
                          key={type}
                          type="button"
                          onClick={() => setVehicleType(type)}
                          className={`flex min-h-[82px] flex-col items-start justify-between rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                            selected
                              ? 'border-[#0057C2] bg-[#EFF6FF]'
                              : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <span
                            className={`text-base font-bold ${
                              selected ? 'text-[#0057C2]' : 'text-slate-900'
                            }`}
                          >
                            {type}
                          </span>
                          <span className="mt-1 text-xs leading-snug text-slate-500">
                            {VEHICLE_DESCRIPTIONS[type]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Familiar Districts (optional multi-select) */}
                <div className="mt-6 border-t border-slate-200 pt-5">
                  <h3 className="flex items-center gap-1.5 text-base font-bold text-[#0F2D59]">
                    <MapPin className="h-4 w-4 text-[#0057C2]" />
                    <span>熟悉的行政區（選填，可多選）</span>
                  </h3>
                  <p className="mt-1 mb-3 text-xs text-slate-500">
                    方便安排路線，可跳過。
                  </p>
                  <DistrictMultiSelect
                    selected={familiarDistricts}
                    onChange={setFamiliarDistricts}
                    emptyHint="未選擇"
                  />
                </div>

                {/* ID Number & Compressed ID Photo Upload */}
                <div className="mt-6 border-t border-slate-200 pt-5">
                  <h3 className="flex items-center gap-1.5 text-base font-bold text-[#0F2D59]">
                    <IdCard className="h-4 w-4 text-[#0057C2]" />
                    <span>身份證資料</span>
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    僅供內部核對，不會公開顯示。
                  </p>

                  <div className="mt-3.5 space-y-4">
                    <div>
                      <label htmlFor="id-number" className="block text-sm font-semibold text-slate-900">
                        身份證號碼 *
                      </label>
                      <input
                        id="id-number"
                        type="text"
                        placeholder="A123456(7)"
                        value={idNumber}
                        onChange={(e) => {
                          setIdNumber(e.target.value.toUpperCase());
                          setStep3Errors((prev) => ({ ...prev, idNumber: '' }));
                        }}
                        className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-sm uppercase text-slate-900 placeholder:font-sans placeholder:normal-case placeholder:text-slate-400 focus:border-[#0057C2] tabular-nums"
                      />
                      {step3Errors.idNumber && (
                        <p className="mt-1 text-xs font-medium text-[#C2410C]">{step3Errors.idNumber}</p>
                      )}
                    </div>

                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        身份證相片 *
                      </p>
                      <input
                        ref={idPhotoInputRef}
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleIdPhotoChange(e)}
                        className="sr-only"
                        id="id-photo-input"
                      />

                      {!idPhoto ? (
                        <label
                          htmlFor="id-photo-input"
                          className="mt-1.5 flex min-h-[108px] cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-[#F8FAFC] px-4 py-5 text-center transition-colors hover:border-[#0057C2] hover:bg-[#EFF6FF]/60"
                        >
                          <Upload className="h-5 w-5 text-[#0057C2]" />
                          <span className="mt-1.5 text-sm font-semibold text-slate-900">
                            {compressingPhoto ? '壓縮中…' : '上傳身份證相片'}
                          </span>
                          <span className="mt-0.5 text-xs text-slate-500">
                            自動壓縮至 1 MB 內
                          </span>
                        </label>
                      ) : (
                        <div className="mt-1.5 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                            <img
                              src={idPhoto.dataUrl}
                              alt="已上傳的身份證相片預覽"
                              onClick={() =>
                                setZoomedImg({ src: idPhoto.dataUrl, title: '身份證相片預覽' })
                              }
                              className="h-28 w-full cursor-zoom-in rounded-lg border border-slate-200 bg-white object-contain sm:w-44"
                            />
                            <div className="min-w-0 flex-1 space-y-1">
                              <p className="text-sm font-semibold text-[#15803D]">
                                已壓縮就緒
                              </p>
                              <p className="font-mono text-xs text-slate-600 tabular-nums">
                                {formatFileSize(idPhoto.originalBytes)} →{' '}
                                {formatFileSize(idPhoto.compressedBytes)}
                              </p>
                              <div className="flex flex-wrap gap-2 pt-2">
                                <label
                                  htmlFor="id-photo-input"
                                  className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  重新選擇
                                </label>
                                <button
                                  type="button"
                                  onClick={() => setIdPhoto(null)}
                                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-[#C2410C] hover:bg-[#FFF7ED] cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  移除
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {step3Errors.idPhoto && (
                        <p className="mt-1.5 text-xs font-medium text-[#C2410C]">{step3Errors.idPhoto}</p>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                  上一步
                </button>
                <button
                  type="button"
                  disabled={compressingPhoto || compressingBankPhoto}
                  onClick={handleStep3Next}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-[#0057C2] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#00449E] disabled:opacity-60 cursor-pointer"
                >
                  下一步：核對資料
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 4 */}
          {step === 4 && (
            <div>
              <h2 className="text-xl font-bold text-[#0F2D59]">
                核對資料
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                確認無誤後送出。
              </p>

              <dl className="mt-5 divide-y divide-slate-200 rounded-xl border border-slate-200">
                <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
                  <dt className="text-sm text-slate-500">拼多多 UID</dt>
                  <dd className="font-mono text-base font-semibold text-[#0F2D59] tabular-nums">
                    {pddUid}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
                  <dt className="text-sm text-slate-500">新號碼確認</dt>
                  <dd className="text-sm font-medium text-[#15803D]">已確認</dd>
                </div>
                {secondAppConfig.enabled && (
                  <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
                    <dt className="text-sm text-slate-500">{secondAppConfig.name}</dt>
                    <dd className="text-sm font-medium text-[#15803D]">
                      {hkzmAppDownloadedConfirmed ? '已安裝' : '未確認'}
                    </dd>
                  </div>
                )}
                {showThirdApp && (
                  <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
                    <dt className="text-sm text-slate-500">{thirdAppConfig.name}</dt>
                    <dd className="text-sm font-medium text-[#15803D]">
                      {thirdAppConfirmed ? '已安裝' : '未確認'}
                    </dd>
                  </div>
                )}
                <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
                  <dt className="text-sm text-slate-500">姓名</dt>
                  <dd className="text-sm font-semibold text-slate-900">{driverName}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
                  <dt className="text-sm text-slate-500">主要電話</dt>
                  <dd className="font-mono text-sm font-medium text-slate-900 tabular-nums">{phone}</dd>
                </div>
                {secondaryPhone.trim() && (
                  <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
                    <dt className="text-sm text-slate-500">副電話</dt>
                    <dd className="font-mono text-sm font-medium text-slate-900 tabular-nums">
                      {secondaryPhone}
                    </dd>
                  </div>
                )}
                <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
                  <dt className="text-sm text-slate-500">車牌</dt>
                  <dd className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {licensePlate}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
                  <dt className="text-sm text-slate-500">所屬類別</dt>
                  <dd className="text-sm font-medium text-slate-900">
                    {AFFILIATION_LABELS[affiliationType]}
                    {affiliationType === 'fleet' && fleetName ? `（${fleetName}）` : ''}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
                  <dt className="text-sm text-slate-500">結算方式</dt>
                  <dd className="text-sm font-medium text-slate-900">
                    {affiliationType === 'fleet'
                      ? SETTLEMENT_LABELS.fleet_managed
                      : SETTLEMENT_LABELS[settlementMethod]}
                  </dd>
                </div>
                {affiliationType !== 'fleet' && settlementMethod === 'bank_transfer' && (
                  <>
                    <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
                      <dt className="text-sm text-slate-500">銀行名稱</dt>
                      <dd className="text-sm font-medium text-slate-900">{bankName}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
                      <dt className="text-sm text-slate-500">戶口名稱</dt>
                      <dd className="text-sm font-medium text-slate-900">{bankAccountName}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
                      <dt className="text-sm text-slate-500">戶口號碼</dt>
                      <dd className="font-mono text-sm font-medium text-slate-900 tabular-nums">
                        {bankAccountNumber}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
                      <dt className="text-sm text-slate-500">銀行咭相片</dt>
                      <dd className="flex items-center gap-2 text-sm font-medium text-[#15803D]">
                        {bankCardPhoto ? (
                          <>
                            <span>已壓縮（{formatFileSize(bankCardPhoto.compressedBytes)}）</span>
                            <button
                              type="button"
                              onClick={() =>
                                setZoomedImg({
                                  src: bankCardPhoto.dataUrl,
                                  title: '銀行咭相片預覽',
                                })
                              }
                              className="text-xs font-semibold text-[#0057C2] underline-offset-2 hover:underline cursor-pointer"
                            >
                              預覽
                            </button>
                          </>
                        ) : (
                          '尚未上傳'
                        )}
                      </dd>
                    </div>
                  </>
                )}
                <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
                  <dt className="text-sm text-slate-500">車輛類型</dt>
                  <dd className="text-sm font-semibold text-[#0057C2]">{vehicleType}</dd>
                </div>
                <div className="flex items-start justify-between gap-4 px-4 py-3.5 sm:px-5">
                  <dt className="shrink-0 text-sm text-slate-500">熟悉的行政區</dt>
                  <dd className="text-right text-sm font-medium text-slate-900">
                    {familiarDistricts.length > 0 ? familiarDistricts.join('、') : '未選擇'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
                  <dt className="text-sm text-slate-500">身份證號碼</dt>
                  <dd className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {idNumber}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
                  <dt className="text-sm text-slate-500">身份證相片</dt>
                  <dd className="flex items-center gap-2 text-sm font-medium text-[#15803D]">
                    {idPhoto ? (
                      <>
                        <span>已壓縮（{formatFileSize(idPhoto.compressedBytes)}）</span>
                        <button
                          type="button"
                          onClick={() =>
                            setZoomedImg({ src: idPhoto.dataUrl, title: '身份證相片預覽' })
                          }
                          className="text-xs font-semibold text-[#0057C2] underline-offset-2 hover:underline cursor-pointer"
                        >
                          預覽
                        </button>
                      </>
                    ) : (
                      '尚未上傳'
                    )}
                  </dd>
                </div>
              </dl>

              <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                  返回修改
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleFinalSubmit}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-[#0057C2] px-7 text-sm font-semibold text-white transition-colors hover:bg-[#00449E] disabled:opacity-60 cursor-pointer"
                >
                  {isSubmitting ? '送出中…' : '確認送出'}
                  <CheckCircle2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right: Persistent Quick Reference Sidebar */}
        <aside className="space-y-6 lg:sticky lg:top-24">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
              <img
                src={COMPANY_LOGO_SRC}
                alt={COMPANY_NAME}
                referrerPolicy="no-referrer"
                className="h-7 w-7 rounded border border-slate-200 object-contain"
              />
              <span className="text-sm font-semibold text-[#0F2D59]">
                UID 圖示參考
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() =>
                  setZoomedImg({
                    src: PDD_HOME_IMG_SRC,
                    title: '圖 1：按右上角齒輪「設置」',
                  })
                }
                className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50 hover:border-[#0057C2] cursor-zoom-in"
              >
                <img
                  src={PDD_HOME_IMG_SRC}
                  alt="右上角齒輪設置圖示"
                  referrerPolicy="no-referrer"
                  className="h-40 w-full object-contain bg-white"
                />
                <span className="block border-t border-slate-100 bg-white py-1.5 text-[11px] font-medium text-slate-700">
                  1. 右上角齒輪
                </span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setZoomedImg({
                    src: UID_EXAMPLE_IMG_SRC,
                    title: '圖 2：按帳戶 UID 旁「復製」',
                  })
                }
                className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50 hover:border-[#0057C2] cursor-zoom-in"
              >
                <img
                  src={UID_EXAMPLE_IMG_SRC}
                  alt="點擊帳戶UID右側復製按鈕"
                  referrerPolicy="no-referrer"
                  className="h-40 w-full object-contain bg-white"
                />
                <span className="block border-t border-slate-100 bg-white py-1.5 text-[11px] font-medium text-slate-700">
                  2. 按「復製」
                </span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-[#0F2D59]">APK 快速下載</h3>
            <div className="mt-3 space-y-2.5">
              {secondAppConfig.enabled && safeSecondAppUrl && (
                <a
                  href={safeSecondAppUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex h-10 w-full items-center justify-between rounded-lg border border-slate-200 bg-[#F8FAFC] px-3.5 text-xs font-semibold text-slate-800 hover:border-[#0057C2] hover:text-[#0057C2]"
                >
                  <span className="truncate pr-2">{secondAppConfig.name}</span>
                  <Download className="h-3.5 w-3.5 shrink-0" />
                </a>
              )}
              {showThirdApp && safeThirdAppUrl && (
                <a
                  href={safeThirdAppUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex h-10 w-full items-center justify-between rounded-lg border border-slate-200 bg-[#F8FAFC] px-3.5 text-xs font-semibold text-slate-800 hover:border-[#0057C2] hover:text-[#0057C2]"
                >
                  <span className="truncate pr-2">{thirdAppConfig.name}</span>
                  <Download className="h-3.5 w-3.5 shrink-0" />
                </a>
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Image Zoom Lightbox */}
      {zoomedImg && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={zoomedImg.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
          onClick={() => setZoomedImg(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-md overflow-hidden rounded-2xl bg-white p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#0F2D59]">{zoomedImg.title}</span>
              <button
                type="button"
                onClick={() => setZoomedImg(null)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                關閉
              </button>
            </div>
            <img
              src={zoomedImg.src}
              alt={zoomedImg.title}
              referrerPolicy="no-referrer"
              className="mx-auto max-h-[76vh] w-auto rounded-lg border border-slate-200 object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
