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
  Smartphone,
  Truck,
} from 'lucide-react';
import { useState } from 'react';
import {
  buildDriverSubmissionSummary,
  copyToClipboard,
  readFromClipboard,
} from '../lib/storage';
import {
  COMPANY_LOGO_SRC,
  COMPANY_NAME,
  DriverApplication,
  getSafeHttpUrl,
  PDD_HOME_IMG_SRC,
  PDD_REGISTER_ENTRY_IMG_SRC,
  PDD_REGISTER_FORM_IMG_SRC,
  SecondAppConfig,
  ThirdAppConfig,
  UID_EXAMPLE_IMG_SRC,
  VEHICLE_DESCRIPTIONS,
  VEHICLE_TYPES,
  VehicleType,
} from '../types/onboarding';

interface DriverWizardProps {
  secondAppConfig: SecondAppConfig;
  thirdAppConfig: ThirdAppConfig;
  onSubmitApplication: (payload: {
    driverName: string;
    phone: string;
    licensePlate: string;
    fleetName: string;
    vehicleType: VehicleType;
    emailOrPhoneConfirmed: boolean;
    pddUid: string;
    hkzmAppDownloadedConfirmed: boolean;
    thirdAppConfirmed: boolean;
  }) => Promise<DriverApplication | null>;
  onGoToStatus: (query: string) => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

type StepNumber = 1 | 2 | 3 | 4;

const STEPS: { number: StepNumber; short: string }[] = [
  { number: 1, short: '商家版與防呆' },
  { number: 2, short: '複製貼上 UID' },
  { number: 3, short: '下載與開戶資料' },
  { number: 4, short: '確認送出' },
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
  const [licensePlate, setLicensePlate] = useState('');
  const [fleetName, setFleetName] = useState('');
  const [vehicleType, setVehicleType] = useState<VehicleType>('Van');
  const [hkzmAppDownloadedConfirmed, setHkzmAppDownloadedConfirmed] = useState(false);
  const [thirdAppConfirmed, setThirdAppConfirmed] = useState(false);
  const [step3Errors, setStep3Errors] = useState<Record<string, string>>({});

  const safeSecondAppUrl = getSafeHttpUrl(secondAppConfig.downloadUrl);
  const safeThirdAppUrl = getSafeHttpUrl(thirdAppConfig.downloadUrl);
  const totalAppCount =
    1 + (secondAppConfig.enabled ? 1 : 0) + (thirdAppConfig.enabled ? 1 : 0);

  const handlePasteUid = async () => {
    const raw = await readFromClipboard();
    if (raw === null) {
      onNotify('瀏覽器未授權直接讀取剪貼簿，請在輸入框長按並選擇「貼上」。', 'info');
      return;
    }
    const digits = raw.replace(/\D+/g, '');
    if (!digits) {
      onNotify('剪貼簿內未找到純數字 UID，請先在拼多多商家版點擊「復製」。', 'info');
      return;
    }
    setPddUid(digits);
    setStep2Error('');
    onNotify(`已貼上帳戶 UID：${digits}`, 'success');
  };

  const handleCopyLink = async (label: string, url: string) => {
    const ok = await copyToClipboard(url);
    onNotify(ok ? `已複製${label}下載連結` : '複製失敗，請手動選取。', ok ? 'success' : 'error');
  };

  const handleStep1Next = () => {
    if (!emailOrPhoneConfirmed) {
      setStep1Error('請先勾選確認您使用的電郵／電話號碼以往未曾註冊過拼多多商家版。');
      return;
    }
    setStep1Error('');
    setStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStep2Next = () => {
    const cleanUid = pddUid.replace(/\D+/g, '');
    if (!cleanUid || cleanUid.length < 5) {
      setStep2Error('請貼上或輸入正確的拼多多商家版純數字「帳戶UID」（至少 5 位數字）。');
      return;
    }
    setPddUid(cleanUid);
    setStep2Error('');
    setStep(3);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStep3Next = () => {
    const errors: Record<string, string> = {};
    if (!driverName.trim()) errors.driverName = '請輸入司機姓名。';
    if (!phone.trim() || phone.replace(/\D+/g, '').length < 8) {
      errors.phone = '請輸入有效的香港或內地聯絡電話。';
    }
    if (!licensePlate.trim()) errors.licensePlate = '請輸入車牌號碼（例如 VG 8821）。';
    if (!fleetName.trim()) errors.fleetName = '請輸入所屬車隊名字（若無可填「獨立個體司機」）。';
    if (secondAppConfig.enabled && !hkzmAppDownloadedConfirmed) {
      errors.hkzmApp = `請勾選確認已下載並安裝「${secondAppConfig.name}」。`;
    }
    if (thirdAppConfig.enabled && !thirdAppConfirmed) {
      errors.thirdApp = `請勾選確認已下載並安裝「${thirdAppConfig.name}」。`;
    }
    setStep3Errors(errors);
    if (Object.keys(errors).length > 0) return;

    setStep(4);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleFinalSubmit = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const cleanUid = pddUid.replace(/\D+/g, '');
      const created = await onSubmitApplication({
        driverName: driverName.trim(),
        phone: phone.trim(),
        licensePlate: licensePlate.trim().toUpperCase(),
        fleetName: fleetName.trim(),
        vehicleType,
        emailOrPhoneConfirmed,
        pddUid: cleanUid,
        hkzmAppDownloadedConfirmed: secondAppConfig.enabled ? hkzmAppDownloadedConfirmed : false,
        thirdAppConfirmed: thirdAppConfig.enabled ? thirdAppConfirmed : false,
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
    setLicensePlate('');
    setFleetName('');
    setVehicleType('Van');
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
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                {COMPANY_NAME}專員核對資料後，會於後台開通
                {[
                  secondAppConfig.enabled ? `「${secondAppConfig.name}」` : '',
                  thirdAppConfig.enabled ? `「${thirdAppConfig.name}」` : '',
                ]
                  .filter(Boolean)
                  .join('及') || '指定 App '}
                帳戶，並透過 WhatsApp 與進度查詢頁提供登入資訊。
              </p>
            </div>
          </div>

          <div className="mt-8 grid gap-4 rounded-xl border border-slate-200 bg-[#F8FAFC] p-5 sm:grid-cols-2">
            <div>
              <p className="text-xs font-medium text-slate-500">案件編號（查詢進度用）</p>
              <p className="mt-1 font-mono text-xl font-semibold text-[#0F2D59] tabular-nums">
                {submittedApp.id}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">拼多多商家版帳戶 UID</p>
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
            {thirdAppConfig.enabled && safeThirdAppUrl && (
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
                請將下方摘要複製並經 WhatsApp 傳送給您的招攬專員，方便加快開戶通知。您亦可隨時以「案件編號」或「車牌」在本站查詢帳號開通狀態。
              </p>
            </div>
          </div>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => handleCopySummary(submittedApp)}
              className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-lg bg-[#0057C2] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#00449E] cursor-pointer"
            >
              <ClipboardCopy className="h-4 w-4" />
              一鍵複製 WhatsApp 摘要
            </button>
            <button
              type="button"
              onClick={() => onGoToStatus(submittedApp.id)}
              className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 cursor-pointer"
            >
              前往查詢開通進度
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-5 text-center">
            <button
              type="button"
              onClick={handleResetWizard}
              className="text-sm font-medium text-slate-500 underline-offset-4 hover:text-slate-800 hover:underline cursor-pointer"
            >
              填寫另一位司機的入職資料
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Compact Header */}
      <div className="mb-8 flex flex-col gap-4 border-b border-slate-200 pb-6 md:flex-row md:items-end md:justify-between">
        <div className="max-w-2xl">
          <div className="mb-3 flex items-center gap-2 text-xs font-medium text-slate-500">
            <span>{COMPANY_NAME}</span>
            <span aria-hidden="true">·</span>
            <span>配送司機入職登記</span>
            <span aria-hidden="true">·</span>
            <span>需安裝 App：{totalAppCount} 款</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F2D59] sm:text-3xl [text-wrap:balance]">
            4 步完成 {totalAppCount} 款配送 App 安裝與開戶登記
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">
            完成拼多多商家版註冊後直接複製貼上帳戶 UID（無需上傳截圖），並下載安裝其餘指定 App 後填寫開戶資料。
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
                <span>第 1 個必裝 App</span>
              </div>
              <h2 className="mt-2 text-xl font-bold text-[#0F2D59]">
                下載與註冊「拼多多商家版」
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                請先在手機下載官方正版「拼多多商家版」，並自行註冊新帳戶。切勿使用來歷不明的連結或非官方安裝檔。
              </p>

              {/* Critical Alert Box */}
              <div className="mt-6 rounded-xl border border-[#FDBA74] bg-[#FFF7ED] p-5">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#EA580C]" />
                  <div>
                    <h3 className="text-sm font-bold text-[#9A3412]">
                      重要防呆提醒：電郵或電話號碼必須未曾註冊過
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-[#9A3412]">
                      申請拼多多商家版帳戶所使用的<strong>電郵號碼或手機號碼，必須以往從未註冊過拼多多商家版</strong>。如果系統提示已註冊過，<strong>必須更換使用另一個新號碼</strong>，否則會影響後台綁定與派單。
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                  <p className="text-xs font-medium text-slate-500">iOS（iPhone / iPad）</p>
                  <p className="mt-1 text-base font-semibold text-slate-900">App Store 官方搜尋</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    打開 App Store 搜尋「拼多多商家版」，認準開發者為「上海寻梦信息技术有限公司」後下載。
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                  <p className="text-xs font-medium text-slate-500">Android（安卓手機）</p>
                  <p className="mt-1 text-base font-semibold text-slate-900">官方網站／應用市場</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    透過拼多多商家後台官網掃碼下載官方 APK，或於騰訊應用寶、華為／小米應用市場搜尋安裝。
                  </p>
                  <a
                    href="https://mms.pinduoduo.com/"
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0057C2] hover:underline"
                  >
                    前往拼多多商家官方入口
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>

              <div className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <h3 className="text-sm font-bold text-[#0F2D59]">
                  註冊方式：必須點選「集運賬號註冊」並填寫資料
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  打開「拼多多商家版」後，請勿直接按「一键快速开店」或微信登入，請跟隨下方兩張圖示點選<strong>「集運賬號註冊」</strong>，再選擇區號（如 <span className="font-mono font-semibold text-slate-800">00852</span>）並輸入未曾註冊過的手機號碼、密碼與驗證碼完成註冊。
                </p>

                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5">
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0F2D59]">圖 1：點選「集運賬號註冊」</span>
                      <button
                        type="button"
                        onClick={() =>
                          setZoomedImg({
                            src: PDD_REGISTER_ENTRY_IMG_SRC,
                            title: '註冊步驟 1：點選「登录」下方的「集運賬號註冊」',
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
                          title: '註冊步驟 1：點選「登录」下方的「集運賬號註冊」',
                        })
                      }
                      className="mx-auto h-72 w-full cursor-zoom-in rounded-lg border border-slate-200 bg-white object-contain"
                    />
                    <p className="mt-2 text-xs leading-relaxed text-slate-600">
                      進入 App 畫面後，點擊<strong>「登录」按鈕下方的藍色文字「集運賬號註冊」</strong>。
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5">
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0F2D59]">圖 2：填寫資料並完成註冊</span>
                      <button
                        type="button"
                        onClick={() =>
                          setZoomedImg({
                            src: PDD_REGISTER_FORM_IMG_SRC,
                            title: '註冊步驟 2：填寫手機號、密碼與驗證碼後按「立即註冊」',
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
                          title: '註冊步驟 2：填寫手機號、密碼與驗證碼後按「立即註冊」',
                        })
                      }
                      className="mx-auto h-72 w-full cursor-zoom-in rounded-lg border border-slate-200 bg-white object-contain"
                    />
                    <p className="mt-2 text-xs leading-relaxed text-slate-600">
                      選擇區號（例如 <span className="font-mono font-semibold text-slate-800">00852</span>），填寫<strong>手機號、登錄密碼、確認密碼</strong>，按「獲取驗證碼」輸入後勾選協議並點擊<strong>「立即註冊」</strong>。
                    </p>
                  </div>
                </div>
              </div>

              <label
                htmlFor="confirm-fresh-account"
                className={`mt-6 flex min-h-[56px] cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${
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
                  className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-300 accent-[#0057C2]"
                />
                <span className="text-sm font-medium leading-relaxed text-slate-900">
                  我已下載官方版「拼多多商家版」並透過<strong>「集運賬號註冊」</strong>填寫資料，確認使用的<strong>電郵／手機號碼以往未曾註冊過</strong>（若已註冊已更換另一個新號碼）。
                </span>
              </label>

              {step1Error && (
                <p role="alert" className="mt-3 text-sm font-medium text-[#C2410C]">
                  {step1Error}
                </p>
              )}

              <div className="mt-8 flex justify-end">
                <button
                  type="button"
                  onClick={handleStep1Next}
                  className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#0057C2] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#00449E] sm:w-auto cursor-pointer"
                >
                  下一步：複製並貼上 UID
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
                <span>無需截圖上傳，一鍵復製貼上即可</span>
              </div>
              <h2 className="mt-2 text-xl font-bold text-[#0F2D59]">
                進入「設置」復製並貼上帳戶 UID
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                登入拼多多商家版後，請跟隨下方兩張圖示點擊右上角齒輪進入「設置」，再按帳戶 UID 右側的「復製」按鈕，回到本頁貼上即可。
              </p>

              {/* Two-step visual screenshots */}
              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0F2D59]">圖 1：按右上角齒輪「設置」</span>
                    <button
                      type="button"
                      onClick={() =>
                        setZoomedImg({
                          src: PDD_HOME_IMG_SRC,
                          title: '步驟 1：進入後按右上角齒輪「設置」',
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
                        title: '步驟 1：進入後按右上角齒輪「設置」',
                      })
                    }
                    className="mx-auto h-64 w-full cursor-zoom-in rounded-lg border border-slate-200 bg-white object-contain"
                  />
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">
                    打開 App 進入首頁後，點擊<strong>右上角齒輪圖示（設置）</strong>進入設定頁。
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0F2D59]">圖 2：點擊 UID 旁「復製」</span>
                    <button
                      type="button"
                      onClick={() =>
                        setZoomedImg({
                          src: UID_EXAMPLE_IMG_SRC,
                          title: '步驟 2：點擊帳戶 UID 右側「復製」按鈕',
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
                        title: '步驟 2：點擊帳戶 UID 右側「復製」按鈕',
                      })
                    }
                    className="mx-auto h-64 w-full cursor-zoom-in rounded-lg border border-slate-200 bg-white object-contain"
                  />
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">
                    在第一行「帳戶UID」（例如 <span className="font-mono font-semibold text-[#0F2D59] tabular-nums">194655701</span>）右側按<strong>「復製」</strong>。
                  </p>
                </div>
              </div>

              {/* Copy-paste UID input */}
              <div className="mt-6">
                <label htmlFor="pdd-uid-input" className="block text-sm font-semibold text-slate-900">
                  貼上拼多多商家版「帳戶UID」（必填，純數字）
                </label>
                <div className="mt-2 flex flex-col gap-2.5 sm:flex-row">
                  <input
                    id="pdd-uid-input"
                    type="text"
                    inputMode="numeric"
                    placeholder="請按右側「一鍵貼上」或長按貼上 UID"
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
                  系統會自動保留純數字。不用上傳截圖，但請確認貼上的數字與「設置」頁完全相同。
                </p>

                {step2Error && (
                  <p role="alert" className="mt-2.5 text-sm font-medium text-[#C2410C]">
                    {step2Error}
                  </p>
                )}
              </div>

              <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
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
                  下一步：下載 App 與填寫資料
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
                <span>下載指定 App 並填寫開戶資料</span>
              </div>
              <h2 className="mt-2 text-xl font-bold text-[#0F2D59]">
                {secondAppConfig.enabled && thirdAppConfig.enabled
                  ? '安裝指定配送 App 並填寫車輛資料'
                  : '確認安裝並填寫車輛資料'}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                以下指定 App 均由{COMPANY_NAME}於後台開通帳戶後提供登入資料，請先點擊下方按鈕下載安裝，再填寫車輛與司機資料。
              </p>

              {/* App 2 Download Card */}
              {secondAppConfig.enabled && (
                <div className="mt-6 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 sm:p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-xs font-semibold text-[#0057C2]">第 2 個必裝 App</p>
                      <h3 className="mt-0.5 text-base font-bold text-[#0F2D59]">{secondAppConfig.name}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">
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
                          下載安裝
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopyLink(secondAppConfig.name, safeSecondAppUrl)}
                          className="inline-flex h-10 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                        >
                          <ClipboardCopy className="h-3.5 w-3.5" />
                          複製網址
                        </button>
                      </div>
                    )}
                  </div>
                  <label
                    htmlFor="confirm-hkzm-app"
                    className="mt-3.5 flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2.5"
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
              {thirdAppConfig.enabled && (
                <div className="mt-4 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 sm:p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-xs font-semibold text-[#0057C2]">第 3 個必裝 App</p>
                      <h3 className="mt-0.5 text-base font-bold text-[#0F2D59]">{thirdAppConfig.name}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">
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
                          下載安裝
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopyLink(thirdAppConfig.name, safeThirdAppUrl)}
                          className="inline-flex h-10 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                        >
                          <ClipboardCopy className="h-3.5 w-3.5" />
                          複製網址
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
              <div className="mt-7 border-t border-slate-200 pt-6">
                <h3 className="text-base font-bold text-[#0F2D59]">開戶基本資料</h3>
                <div className="mt-4 grid gap-5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="driver-name" className="block text-sm font-semibold text-slate-900">
                      司機姓名 *
                    </label>
                    <input
                      id="driver-name"
                      type="text"
                      placeholder="例如：陳大文"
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
                    <label htmlFor="driver-phone" className="block text-sm font-semibold text-slate-900">
                      聯絡電話（WhatsApp） *
                    </label>
                    <input
                      id="driver-phone"
                      type="tel"
                      placeholder="例如：9123 4567"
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
                    <label htmlFor="license-plate" className="block text-sm font-semibold text-slate-900">
                      車牌號碼 *
                    </label>
                    <input
                      id="license-plate"
                      type="text"
                      placeholder="例如：VG 8821"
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
                    <label htmlFor="fleet-name" className="block text-sm font-semibold text-slate-900">
                      車隊名字 *
                    </label>
                    <input
                      id="fleet-name"
                      type="text"
                      placeholder="例如：迅達車隊（或填獨立個體司機）"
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
                  </div>
                </div>

                {/* Vehicle type selector */}
                <div className="mt-6">
                  <p className="text-sm font-semibold text-slate-900">使用車輛類型 *</p>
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
                  onClick={handleStep3Next}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-[#0057C2] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#00449E] cursor-pointer"
                >
                  下一步：最終核對資料
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 4 */}
          {step === 4 && (
            <div>
              <h2 className="text-xl font-bold text-[#0F2D59]">
                送出前請最後核對以下資料
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                確認無誤後點擊「確認送出登記」，系統會立即建立您的案件編號，方便追蹤專員開通帳號的進度。
              </p>

              <dl className="mt-6 divide-y divide-slate-200 rounded-xl border border-slate-200">
                <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
                  <dt className="text-sm text-slate-500">拼多多商家版 UID</dt>
                  <dd className="font-mono text-base font-semibold text-[#0F2D59] tabular-nums">
                    {pddUid}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
                  <dt className="text-sm text-slate-500">未註冊電郵／號碼確認</dt>
                  <dd className="text-sm font-medium text-[#15803D]">已確認使用新號碼</dd>
                </div>
                {secondAppConfig.enabled && (
                  <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
                    <dt className="text-sm text-slate-500">{secondAppConfig.name}</dt>
                    <dd className="text-sm font-medium text-[#15803D]">
                      {hkzmAppDownloadedConfirmed ? '已確認下載安裝' : '尚未確認'}
                    </dd>
                  </div>
                )}
                {thirdAppConfig.enabled && (
                  <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
                    <dt className="text-sm text-slate-500">{thirdAppConfig.name}</dt>
                    <dd className="text-sm font-medium text-[#15803D]">
                      {thirdAppConfirmed ? '已確認下載安裝' : '尚未確認'}
                    </dd>
                  </div>
                )}
                <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
                  <dt className="text-sm text-slate-500">司機姓名</dt>
                  <dd className="text-sm font-semibold text-slate-900">{driverName}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
                  <dt className="text-sm text-slate-500">聯絡電話</dt>
                  <dd className="font-mono text-sm font-medium text-slate-900 tabular-nums">{phone}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
                  <dt className="text-sm text-slate-500">車牌號碼</dt>
                  <dd className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {licensePlate}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
                  <dt className="text-sm text-slate-500">車隊名字</dt>
                  <dd className="text-sm font-medium text-slate-900">{fleetName}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
                  <dt className="text-sm text-slate-500">車輛類型</dt>
                  <dd className="text-sm font-semibold text-[#0057C2]">{vehicleType}</dd>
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
                  {isSubmitting ? '送出中…' : '確認送出登記'}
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
                快速取得拼多多 UID 步驟
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() =>
                  setZoomedImg({
                    src: PDD_HOME_IMG_SRC,
                    title: '步驟 1：進入後按右上角齒輪「設置」',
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
                  1. 按右上角齒輪
                </span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setZoomedImg({
                    src: UID_EXAMPLE_IMG_SRC,
                    title: '步驟 2：點擊帳戶 UID 右側「復製」按鈕',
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
                  2. 按「復製」UID
                </span>
              </button>
            </div>
            <p className="mt-2.5 text-center text-[11px] text-slate-500">
              點擊任一圖片可放大檢視
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-[#0F2D59]">APK 快速下載連結</h3>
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
              {thirdAppConfig.enabled && safeThirdAppUrl && (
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
            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              以上指定 App 均需由{COMPANY_NAME}開通帳戶後提供登入帳號與密碼。
            </p>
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
