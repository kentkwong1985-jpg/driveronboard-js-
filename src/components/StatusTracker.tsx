import {
  AlertTriangle,
  Check,
  ClipboardCopy,
  Clock,
  Download,
  KeyRound,
  Search,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { copyToClipboard, formatDateTime } from '../lib/storage';
import {
  ApplicationStatus,
  COMPANY_NAME,
  DriverApplication,
  getSafeHttpUrl,
  isAppVisibleToDrivers,
  SecondAppConfig,
  STATUS_LABELS,
  ThirdAppConfig,
} from '../types/onboarding';

interface StatusTrackerProps {
  secondAppConfig: SecondAppConfig;
  thirdAppConfig: ThirdAppConfig;
  initialQuery?: string;
  onStartOnboarding: () => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

const PROGRESS_STAGES: { status: ApplicationStatus; title: string; detail: string }[] = [
  { status: 'pending_review', title: '資料已提交', detail: '等待專員核對資料與 UID' },
  { status: 'ready_to_provision', title: '核對完成', detail: '正於後台建立指定配送 App 帳戶' },
  { status: 'completed', title: '帳號已開通', detail: '可複製登入帳號與密碼開始使用' },
];

function getStageIndex(status: ApplicationStatus): number {
  if (status === 'completed') return 2;
  if (status === 'ready_to_provision') return 1;
  return 0;
}

export default function StatusTracker({
  secondAppConfig,
  thirdAppConfig,
  initialQuery = '',
  onStartOnboarding,
  onNotify,
}: StatusTrackerProps) {
  const [query, setQuery] = useState(initialQuery);
  const [searchedQuery, setSearchedQuery] = useState('');
  const [matchedApps, setMatchedApps] = useState<DriverApplication[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const showThirdApp = isAppVisibleToDrivers(thirdAppConfig);
  const safeSecondAppUrl = getSafeHttpUrl(secondAppConfig.downloadUrl);
  const safeThirdAppUrl = getSafeHttpUrl(thirdAppConfig.downloadUrl);

  const performLookup = useCallback(async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setSearchedQuery('');
      setMatchedApps([]);
      setErrorMsg('');
      return;
    }

    setLoading(true);
    setErrorMsg('');
    setSearchedQuery(trimmed);

    try {
      const res = await fetch(`/api/applications/lookup?q=${encodeURIComponent(trimmed)}`);
      const payload = (await res.json()) as {
        applications?: DriverApplication[];
        error?: string;
      };
      if (!res.ok) {
        setMatchedApps([]);
        setErrorMsg(payload.error || '查詢失敗，請確認輸入內容。');
        return;
      }
      setMatchedApps(payload.applications ?? []);
    } catch {
      setMatchedApps([]);
      setErrorMsg('無法連線至伺服器，請稍後再試。');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
      void performLookup(initialQuery);
    }
  }, [initialQuery, performLookup]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void performLookup(query);
  };

  const handleCopy = async (label: string, value: string) => {
    const ok = await copyToClipboard(value);
    onNotify(ok ? `已複製${label}` : '複製失敗，請手動選取。', ok ? 'success' : 'error');
  };

  return (
    <section className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8 animate-subtle-rise">
      <div className="mb-8 border-b border-slate-200 pb-6">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
          <span>{COMPANY_NAME}</span>
          <span aria-hidden="true">·</span>
          <span>司機自助進度查詢</span>
        </div>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#0F2D59] sm:text-3xl">
          查詢帳號開通進度與登入資料
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          請輸入完整的案件編號、車牌號碼、主要／副聯絡號碼或拼多多 UID，即時查看審核狀態與
          {[
            secondAppConfig.enabled ? secondAppConfig.name : '',
            showThirdApp ? thirdAppConfig.name : '',
          ]
            .filter(Boolean)
            .join('／') || '配送 App'}
          登入資訊。
        </p>

        <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="例如：ZX-20261221-001 或 KK2345 或 64898603"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-12 w-full rounded-lg border border-slate-300 bg-white pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-12 shrink-0 items-center justify-center rounded-lg bg-[#0057C2] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#00449E] disabled:opacity-60 cursor-pointer"
          >
            {loading ? '查詢中…' : '查詢進度'}
          </button>
        </form>
      </div>

      {errorMsg && (
        <div role="alert" className="mb-6 rounded-xl border border-[#FDBA74] bg-[#FFF7ED] px-4 py-3 text-sm text-[#9A3412]">
          {errorMsg}
        </div>
      )}

      {!searchedQuery ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <Clock className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-base font-semibold text-slate-900">請輸入查詢條件開始檢索</p>
          <p className="mt-1.5 text-sm text-slate-500">
            尚未提交入職資料？您可以先前往完成拼多多商家版 UID 與車輛資料登記。
          </p>
          <button
            type="button"
            onClick={onStartOnboarding}
            className="mt-5 inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            前往司機入職登記
          </button>
        </div>
      ) : loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          正在查詢案件進度…
        </div>
      ) : matchedApps.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-base font-semibold text-slate-900">找不到符合「{searchedQuery}」的案件</p>
          <p className="mt-1.5 text-sm text-slate-500">
            請確認輸入的是完整的案件編號、車牌、電話或拼多多 UID，或聯絡您的招攬專員協助查詢。
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {matchedApps.map((app) => {
            const stageIdx = getStageIndex(app.status);
            const isIssue = app.status === 'uid_issue';
            const isDone = app.status === 'completed';

            return (
              <article
                key={app.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7"
              >
                <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-[#0F2D59] tabular-nums">
                        {app.id}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatDateTime(app.updatedAt)}</span>
                    </div>
                    <h2 className="mt-1.5 text-lg font-bold text-slate-900">
                      {app.driverName}（<span className="font-mono tabular-nums">{app.licensePlate}</span>）
                    </h2>
                    <p className="mt-0.5 text-sm text-slate-600">
                      {app.fleetName} · {app.vehicleType} · 拼多多 UID{' '}
                      <span className="font-mono font-medium text-slate-900 tabular-nums">
                        {app.pddUid}
                      </span>
                    </p>
                    {app.assignedDistricts && app.assignedDistricts.length > 0 && (
                      <p className="mt-1 text-xs text-slate-600">
                        負責行政區：
                        <span className="font-medium text-[#0F2D59]">
                          {app.assignedDistricts.join('、')}
                        </span>
                      </p>
                    )}
                  </div>

                  <div className="text-left sm:text-right shrink-0">
                    <span
                      className={`text-sm font-semibold ${
                        isDone
                          ? 'text-[#15803D]'
                          : isIssue
                            ? 'text-[#EA580C]'
                            : 'text-[#0057C2]'
                      }`}
                    >
                      {STATUS_LABELS[app.status]}
                    </span>
                  </div>
                </div>

                <div className="mt-6 grid gap-4 sm:grid-cols-3">
                  {PROGRESS_STAGES.map((stage, idx) => {
                    const completed = !isIssue && idx < stageIdx;
                    const active = !isIssue && idx === stageIdx;
                    return (
                      <div key={stage.status} className="flex items-start gap-3">
                        <span
                          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-semibold tabular-nums ${
                            completed || (isDone && idx === 2)
                              ? 'bg-[#15803D] text-white'
                              : active
                                ? 'bg-[#0057C2] text-white'
                                : 'bg-slate-200 text-slate-500'
                          }`}
                        >
                          {completed || (isDone && idx === 2) ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            idx + 1
                          )}
                        </span>
                        <div>
                          <p
                            className={`text-sm font-semibold ${
                              active || completed || (isDone && idx === 2)
                                ? 'text-slate-900'
                                : 'text-slate-400'
                            }`}
                          >
                            {stage.title}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">{stage.detail}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {isIssue && (
                  <div className="mt-6 rounded-xl border border-[#FDBA74] bg-[#FFF7ED] p-4 text-sm text-[#9A3412]">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#EA580C]" />
                      <div>
                        <p className="font-semibold">需要補充或再次確認資料</p>
                        <p className="mt-1 leading-relaxed">
                          {app.specialistNote ||
                            '專員需要與您確認拼多多商家版 UID 或車輛資訊，請聯絡招攬專員。'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {isDone && (
                  <div className="mt-6 space-y-4">
                    {secondAppConfig.enabled && (
                      <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-sm font-bold text-[#166534]">
                            <KeyRound className="h-4 w-4" />
                            <span>{secondAppConfig.name} 登入資訊</span>
                          </div>
                          {safeSecondAppUrl && (
                            <a
                              href={safeSecondAppUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#166534] underline-offset-2 hover:underline"
                            >
                              <Download className="h-3.5 w-3.5" />
                              下載 App
                            </a>
                          )}
                        </div>
                        <div className="mt-3.5 grid gap-3 sm:grid-cols-2">
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3.5 py-2.5">
                            <div className="min-w-0">
                              <p className="text-xs text-slate-500">登入帳號</p>
                              <p className="truncate font-mono text-sm font-semibold text-slate-900 tabular-nums">
                                {app.hkzmAccount || '（請聯絡專員取得）'}
                              </p>
                            </div>
                            {app.hkzmAccount && (
                              <button
                                type="button"
                                onClick={() => handleCopy(`${secondAppConfig.name}帳號`, app.hkzmAccount)}
                                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                <ClipboardCopy className="h-3.5 w-3.5" />
                                複製
                              </button>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3.5 py-2.5">
                            <div className="min-w-0">
                              <p className="text-xs text-slate-500">初始密碼／登入指示</p>
                              <p className="truncate font-mono text-sm font-semibold text-slate-900">
                                {app.hkzmTempPassword || '（請聯絡專員取得）'}
                              </p>
                            </div>
                            {app.hkzmTempPassword && (
                              <button
                                type="button"
                                onClick={() => handleCopy(`${secondAppConfig.name}密碼`, app.hkzmTempPassword)}
                                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                <ClipboardCopy className="h-3.5 w-3.5" />
                                複製
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {showThirdApp && (
                      <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-sm font-bold text-[#166534]">
                            <KeyRound className="h-4 w-4" />
                            <span>{thirdAppConfig.name} 登入資訊</span>
                          </div>
                          {safeThirdAppUrl && (
                            <a
                              href={safeThirdAppUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#166534] underline-offset-2 hover:underline"
                            >
                              <Download className="h-3.5 w-3.5" />
                              下載 App
                            </a>
                          )}
                        </div>
                        <div className="mt-3.5 grid gap-3 sm:grid-cols-2">
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3.5 py-2.5">
                            <div className="min-w-0">
                              <p className="text-xs text-slate-500">登入帳號</p>
                              <p className="truncate font-mono text-sm font-semibold text-slate-900 tabular-nums">
                                {app.thirdAppAccount || '（請聯絡專員取得）'}
                              </p>
                            </div>
                            {app.thirdAppAccount && (
                              <button
                                type="button"
                                onClick={() => handleCopy(`${thirdAppConfig.name}帳號`, app.thirdAppAccount)}
                                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                <ClipboardCopy className="h-3.5 w-3.5" />
                                複製
                              </button>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3.5 py-2.5">
                            <div className="min-w-0">
                              <p className="text-xs text-slate-500">初始密碼／登入指示</p>
                              <p className="truncate font-mono text-sm font-semibold text-slate-900">
                                {app.thirdAppTempPassword || '（請聯絡專員取得）'}
                              </p>
                            </div>
                            {app.thirdAppTempPassword && (
                              <button
                                type="button"
                                onClick={() => handleCopy(`${thirdAppConfig.name}密碼`, app.thirdAppTempPassword)}
                                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                <ClipboardCopy className="h-3.5 w-3.5" />
                                複製
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {app.specialistNote && (
                      <p className="text-xs text-slate-600">專員備註：{app.specialistNote}</p>
                    )}
                  </div>
                )}

                {!isIssue && !isDone && app.specialistNote && (
                  <p className="mt-5 border-t border-slate-100 pt-4 text-xs text-slate-600">
                    專員備註：{app.specialistNote}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
