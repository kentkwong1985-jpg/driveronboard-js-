import {
  AlertTriangle,
  ArrowRight,
  ClipboardCopy,
  Download,
  ExternalLink,
} from 'lucide-react';
import { copyToClipboard } from '../lib/storage';
import {
  COMPANY_NAME,
  getSafeHttpUrl,
  isAppVisibleToDrivers,
  PDD_HOME_IMG_SRC,
  PDD_REGISTER_ENTRY_IMG_SRC,
  PDD_REGISTER_FORM_IMG_SRC,
  SecondAppConfig,
  ThirdAppConfig,
  UID_EXAMPLE_IMG_SRC,
  VEHICLE_DESCRIPTIONS,
  VEHICLE_TYPES,
} from '../types/onboarding';

interface GuideViewProps {
  secondAppConfig: SecondAppConfig;
  thirdAppConfig: ThirdAppConfig;
  onStartOnboarding: () => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

export default function GuideView({
  secondAppConfig,
  thirdAppConfig,
  onStartOnboarding,
  onNotify,
}: GuideViewProps) {
  const showThirdApp = isAppVisibleToDrivers(thirdAppConfig);
  const safeSecondAppUrl = getSafeHttpUrl(secondAppConfig.downloadUrl);
  const safeThirdAppUrl = getSafeHttpUrl(thirdAppConfig.downloadUrl);
  const totalAppCount = 1 + (secondAppConfig.enabled ? 1 : 0) + (showThirdApp ? 1 : 0);

  const handleCopy = async (label: string, url: string) => {
    const ok = await copyToClipboard(url);
    onNotify(ok ? `已複製${label}下載連結` : '複製失敗', ok ? 'success' : 'error');
  };

  return (
    <section className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8 animate-subtle-rise">
      <div className="mb-6 flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {COMPANY_NAME} · 教學指引
          </p>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-[#0F2D59] sm:text-3xl">
            {totalAppCount} 款 App 安裝與 UID 教學
          </h1>
        </div>

        <button
          type="button"
          onClick={onStartOnboarding}
          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#0057C2] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#00449E] cursor-pointer"
        >
          開始登記
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* Warning banner */}
      <div className="mb-6 rounded-2xl border border-[#FDBA74] bg-[#FFF7ED] p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#EA580C]" />
          <div>
            <h2 className="text-sm font-bold text-[#9A3412] sm:text-base">
              必須使用未註冊過的新號碼
            </h2>
            <p className="mt-1 text-sm text-[#9A3412]">
              已註冊商家版的電郵／手機號無法綁定，請改用新號碼。
            </p>
          </div>
        </div>
      </div>

      {/* Section 1: App 1 + Registration & UID Screenshots */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
        <p className="text-xs font-semibold text-[#0057C2]">01. 拼多多商家版</p>
        <h2 className="mt-1 text-xl font-bold text-[#0F2D59]">下載、註冊與複製 UID</h2>

        <ol className="mt-4 space-y-2 text-sm leading-relaxed text-slate-700">
          <li>
            <strong className="text-slate-900">1. 下載：</strong>
            iPhone 於 App Store 搜尋；Android 從官網或應用市場下載。
            <a
              href="https://mms.pinduoduo.com/"
              target="_blank"
              rel="noreferrer"
              className="ml-2 inline-flex items-center gap-1 text-xs font-semibold text-[#0057C2] hover:underline"
            >
              官方入口
              <ExternalLink className="h-3 w-3" />
            </a>
          </li>
          <li>
            <strong className="text-slate-900">2. 註冊：</strong>
            勿按「一键快速开店」或微信登入。點<strong>「集運賬號註冊」</strong>，選區號 <span className="font-mono font-semibold text-slate-900">00852</span>，用新號碼完成註冊。
          </li>
          <li>
            <strong className="text-slate-900">3. 複製 UID：</strong>
            點右上角齒輪「設置」，按 UID 旁「復製」，回來貼上即可（免截圖）。
          </li>
        </ol>

        <h3 className="mt-6 text-sm font-bold text-[#0F2D59]">一、集運賬號註冊</h3>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5">
            <p className="mb-2 text-xs font-bold text-[#0F2D59]">圖 1：點「集運賬號註冊」</p>
            <img
              src={PDD_REGISTER_ENTRY_IMG_SRC}
              alt="拼多多商家版起始頁「集運賬號註冊」入口"
              referrerPolicy="no-referrer"
              className="mx-auto max-h-[360px] w-full rounded-lg border border-slate-200 bg-white object-contain"
            />
          </div>
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5">
            <p className="mb-2 text-xs font-bold text-[#0F2D59]">圖 2：填資料按「立即註冊」</p>
            <img
              src={PDD_REGISTER_FORM_IMG_SRC}
              alt="拼多多商家版集運賬號註冊表單"
              referrerPolicy="no-referrer"
              className="mx-auto max-h-[360px] w-full rounded-lg border border-slate-200 bg-white object-contain"
            />
          </div>
        </div>

        <h3 className="mt-6 text-sm font-bold text-[#0F2D59]">二、取得帳戶 UID</h3>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5">
            <p className="mb-2 text-xs font-bold text-[#0F2D59]">圖 1：按右上角齒輪「設置」</p>
            <img
              src={PDD_HOME_IMG_SRC}
              alt="拼多多商家版首頁右上角齒輪設置圖示"
              referrerPolicy="no-referrer"
              className="mx-auto max-h-[360px] w-full rounded-lg border border-slate-200 bg-white object-contain"
            />
          </div>
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5">
            <p className="mb-2 text-xs font-bold text-[#0F2D59]">圖 2：按「帳戶UID」旁「復製」</p>
            <img
              src={UID_EXAMPLE_IMG_SRC}
              alt="拼多多商家版設置頁面帳戶 UID 194655701 右側復製按鈕"
              referrerPolicy="no-referrer"
              className="mx-auto max-h-[360px] w-full rounded-lg border border-slate-200 bg-white object-contain"
            />
          </div>
        </div>
      </div>

      {/* Section 2: App 2 Download + Data */}
      <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-semibold text-[#0057C2]">02. {secondAppConfig.name}</p>
            <h2 className="mt-1 text-xl font-bold text-[#0F2D59]">下載安裝 APK</h2>
            <p className="mt-1.5 text-sm text-slate-600">
              {secondAppConfig.downloadHint}
            </p>
          </div>
          {secondAppConfig.enabled && safeSecondAppUrl && (
            <div className="flex flex-wrap gap-2 shrink-0">
              <a
                href={safeSecondAppUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#0057C2] px-4 text-xs font-semibold text-white hover:bg-[#00449E] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                下載 APK
              </a>
              <button
                type="button"
                onClick={() => handleCopy(secondAppConfig.name, safeSecondAppUrl)}
                className="inline-flex h-10 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                <ClipboardCopy className="h-3.5 w-3.5" />
                複製連結
              </button>
            </div>
          )}
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          {VEHICLE_TYPES.map((type) => (
            <div key={type} className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5">
              <p className="text-sm font-bold text-[#0F2D59]">{type}</p>
              <p className="mt-0.5 text-xs text-slate-600">
                {VEHICLE_DESCRIPTIONS[type]}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Section 3: App 3 Download */}
      {showThirdApp && (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-xs font-semibold text-[#0057C2]">03. {thirdAppConfig.name}</p>
              <h2 className="mt-1 text-xl font-bold text-[#0F2D59]">下載安裝 APK</h2>
              <p className="mt-1.5 text-sm text-slate-600">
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
                  onClick={() => handleCopy(thirdAppConfig.name, safeThirdAppUrl)}
                  className="inline-flex h-10 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  <ClipboardCopy className="h-3.5 w-3.5" />
                  複製連結
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
