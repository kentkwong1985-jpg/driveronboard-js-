import {
  CheckCircle2,
  ClipboardCopy,
  Download,
  Eye,
  FileText,
  KeyRound,
  LogOut,
  MessageSquare,
  RefreshCw,
  User,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { copyToClipboard, formatBytes, formatDateTime } from '../lib/storage';
import {
  AFFILIATION_LABELS,
  COMPANY_NAME,
  DRIVER_STATEMENT_STATUS_ORDER,
  DriverAccountSummary,
  DriverApplication,
  FleetAccountSummary,
  FleetApplication,
  inferAffiliationType,
  isAppVisibleToDrivers,
  PortalRole,
  SecondAppConfig,
  ServiceStatement,
  SETTLEMENT_LABELS,
  STATEMENT_STATUS_LABELS,
  StatementMessageAction,
  StatementStatus,
  ThirdAppConfig,
} from '../types/onboarding';
import ChangePasswordModal from './ChangePasswordModal';
import FleetPortalView from './FleetPortalView';

interface DriverPortalProps {
  driverToken: string | null;
  portalRole: PortalRole | null;
  onSetPortalSession: (token: string | null, role: PortalRole | null) => void;
  secondAppConfig: SecondAppConfig;
  thirdAppConfig: ThirdAppConfig;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

type PortalTab = 'statements' | 'profile';
type StatementFilter = 'all' | StatementStatus;

const ACTION_LABELS: Record<StatementMessageAction, string> = {
  uploaded: '上傳單據',
  feedback: '司機反饋',
  replied: '財務回覆',
  pdf_updated: '更新 PDF',
  confirmed: '確認單據',
  invoice_uploaded: '上傳發票',
  paid: '已過帳',
};

function getStatusColorClass(status: StatementStatus): string {
  if (status === 'paid') return 'text-[#15803D]';
  if (status === 'feedback_submitted') return 'text-[#EA580C]';
  if (status === 'confirmed_pending_payout') return 'text-[#0F2D59]';
  return 'text-[#0057C2]';
}

async function readSafeJson<T>(res: Response): Promise<{ ok: boolean; data: T | null; error?: string }> {
  const raw = await res.text();
  if (!raw) return { ok: res.ok, data: null };
  try {
    const parsed = JSON.parse(raw) as T & { error?: string };
    return { ok: res.ok, data: parsed, error: parsed.error };
  } catch {
    return { ok: false, data: null, error: `伺服器回應異常（HTTP ${res.status}）` };
  }
}

export default function DriverPortal({
  driverToken,
  portalRole,
  onSetPortalSession,
  secondAppConfig,
  thirdAppConfig,
  onNotify,
}: DriverPortalProps) {
  const [loginName, setLoginName] = useState('');
  const [password, setPassword] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [account, setAccount] = useState<DriverAccountSummary | null>(null);
  const [profile, setProfile] = useState<DriverApplication | null>(null);
  const [statements, setStatements] = useState<ServiceStatement[]>([]);
  const [loadingPortal, setLoadingPortal] = useState(false);

  const [initialFleet, setInitialFleet] = useState<FleetApplication | null>(null);
  const [initialFleetAccount, setInitialFleetAccount] = useState<FleetAccountSummary | null>(null);
  const [initialFleetStatements, setInitialFleetStatements] = useState<ServiceStatement[]>([]);

  const [activeTab, setActiveTab] = useState<PortalTab>('statements');
  const [statusFilter, setStatusFilter] = useState<StatementFilter>('all');
  const [selectedStatementId, setSelectedStatementId] = useState<string | null>(null);

  const [feedbackText, setFeedbackText] = useState('');
  const [submittingFeedback, setSubmittingFeedback] = useState(false);
  const [confirmStepOpen, setConfirmStepOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const [idPhotoUrl, setIdPhotoUrl] = useState<string | null>(null);
  const [bankCardPhotoUrl, setBankCardPhotoUrl] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{
    title: string;
    url: string;
    mimeType: string;
    fileName: string;
  } | null>(null);
  const [loadingDocKey, setLoadingDocKey] = useState<string | null>(null);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);

  const showThirdApp = isAppVisibleToDrivers(thirdAppConfig);

  const clearPreviewDoc = useCallback(() => {
    setPreviewDoc((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (idPhotoUrl) URL.revokeObjectURL(idPhotoUrl);
    };
  }, [idPhotoUrl]);

  useEffect(() => {
    return () => {
      if (bankCardPhotoUrl) URL.revokeObjectURL(bankCardPhotoUrl);
    };
  }, [bankCardPhotoUrl]);

  const fetchPortalData = useCallback(
    async (token: string) => {
      setLoadingPortal(true);
      try {
        const res = await fetch('/api/driver/me', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const parsed = await readSafeJson<{
          account?: DriverAccountSummary | null;
          profile?: DriverApplication | null;
          statements?: ServiceStatement[];
        }>(res);
        if (res.status === 401) {
          onSetPortalSession(null, null);
          setAccount(null);
          setProfile(null);
          setStatements([]);
          onNotify('登入已過期，請重新登入。', 'info');
          return;
        }
        if (!parsed.ok || !parsed.data?.profile) {
          onNotify(parsed.error || '讀取資料失敗。', 'error');
          return;
        }
        const loadedProfile = parsed.data.profile;
        setAccount(parsed.data.account ?? null);
        setProfile(loadedProfile);
        if (inferAffiliationType(loadedProfile) === 'fleet') {
          setStatements([]);
          setSelectedStatementId(null);
          setActiveTab('profile');
        } else {
          const list = parsed.data.statements ?? [];
          setStatements(list);
          setSelectedStatementId((prev) =>
            prev && list.some((s) => s.id === prev) ? prev : list[0]?.id ?? null
          );
        }
      } catch {
        onNotify('無法連線至伺服器。', 'error');
      } finally {
        setLoadingPortal(false);
      }
    },
    [onNotify, onSetPortalSession]
  );

  useEffect(() => {
    if (driverToken && portalRole === 'driver' && !profile) {
      void fetchPortalData(driverToken);
    }
  }, [driverToken, portalRole, profile, fetchPortalData]);

  // Fetch driver's own ID and bank card photos when opening profile tab
  useEffect(() => {
    if (!driverToken || activeTab !== 'profile' || !profile) return;
    let active = true;

    const loadPhoto = async (
      hasPhoto: boolean | undefined,
      endpoint: string,
      setter: (url: string | null) => void
    ) => {
      if (!hasPhoto) {
        setter(null);
        return;
      }
      try {
        const res = await fetch(endpoint, {
          headers: { Authorization: `Bearer ${driverToken}` },
        });
        if (!res.ok || !active) return;
        const blob = await res.blob();
        if (!active) return;
        setter(URL.createObjectURL(blob));
      } catch {
        // leave empty on transient error
      }
    };

    void loadPhoto(profile.hasIdPhoto, '/api/driver/me/id-photo', (url) => {
      setIdPhotoUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    });
    void loadPhoto(profile.hasBankCardPhoto, '/api/driver/me/bank-card-photo', (url) => {
      setBankCardPhotoUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    });

    return () => {
      active = false;
    };
  }, [driverToken, activeTab, profile]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (!loginName.trim() || !password) {
      setLoginError('請輸入帳號與密碼。');
      return;
    }
    setLoggingIn(true);
    setLoginError('');
    try {
      const res = await fetch('/api/portal/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loginName: loginName.trim(), password }),
      });
      const parsed = await readSafeJson<{
        token?: string;
        role?: PortalRole;
        account?: DriverAccountSummary | null;
        profile?: DriverApplication | null;
        fleetAccount?: FleetAccountSummary | null;
        fleet?: FleetApplication | null;
        statements?: ServiceStatement[];
      }>(res);
      if (!parsed.ok || !parsed.data?.token || !parsed.data.role) {
        setLoginError(parsed.error || '登入失敗，請確認帳號與密碼。');
        return;
      }

      setPassword('');

      if (parsed.data.role === 'fleet') {
        setAccount(null);
        setProfile(null);
        setStatements([]);
        setSelectedStatementId(null);
        setInitialFleet(parsed.data.fleet ?? null);
        setInitialFleetAccount(parsed.data.fleetAccount ?? null);
        setInitialFleetStatements(parsed.data.statements ?? []);
        onSetPortalSession(parsed.data.token, 'fleet');
        onNotify('車隊登入成功。', 'success');
        return;
      }

      const loadedProfile = parsed.data.profile ?? null;
      const isFleetDriver = loadedProfile ? inferAffiliationType(loadedProfile) === 'fleet' : false;
      setInitialFleet(null);
      setInitialFleetAccount(null);
      setInitialFleetStatements([]);
      setAccount(parsed.data.account ?? null);
      setProfile(loadedProfile);
      if (isFleetDriver) {
        setStatements([]);
        setSelectedStatementId(null);
        setActiveTab('profile');
      } else {
        const list = parsed.data.statements ?? [];
        setStatements(list);
        setSelectedStatementId(list[0]?.id ?? null);
        setActiveTab('statements');
      }
      onSetPortalSession(parsed.data.token, 'driver');
      onNotify('登入成功。', 'success');
    } catch {
      setLoginError('無法連線至伺服器。');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    const token = driverToken;
    clearPreviewDoc();
    onSetPortalSession(null, null);
    setAccount(null);
    setProfile(null);
    setStatements([]);
    setInitialFleet(null);
    setInitialFleetAccount(null);
    setInitialFleetStatements([]);
    setSelectedStatementId(null);
    setFeedbackText('');
    setConfirmStepOpen(false);
    setPasswordModalOpen(false);
    if (token) {
      try {
        await fetch('/api/portal/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // ignore network error on logout
      }
    }
    onNotify('已登出登入專區。', 'info');
  };

  const filteredStatements = useMemo(() => {
    if (statusFilter === 'all') return statements;
    return statements.filter((s) => s.status === statusFilter);
  }, [statements, statusFilter]);

  const selectedStatement = useMemo(
    () => statements.find((s) => s.id === selectedStatementId) ?? null,
    [statements, selectedStatementId]
  );

  const pendingConfirmCount = useMemo(
    () => statements.filter((s) => s.status === 'pending_confirmation').length,
    [statements]
  );

  const openOrDownloadDoc = async (
    endpoint: string,
    fileName: string,
    title: string,
    mode: 'preview' | 'download',
    key: string
  ) => {
    if (!driverToken) return;
    setLoadingDocKey(key);
    try {
      const res = await fetch(endpoint, {
        headers: { Authorization: `Bearer ${driverToken}` },
      });
      if (res.status === 401) {
        onSetPortalSession(null, null);
        onNotify('登入已過期，請重新登入。', 'info');
        return;
      }
      if (!res.ok) {
        const errParsed = await readSafeJson<{ error?: string }>(res);
        onNotify(errParsed.error || '讀取檔案失敗。', 'error');
        return;
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      if (mode === 'download') {
        const link = document.createElement('a');
        link.href = objectUrl;
        link.setAttribute('download', fileName);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      } else {
        setPreviewDoc((prev) => {
          if (prev) URL.revokeObjectURL(prev.url);
          return {
            title,
            url: objectUrl,
            mimeType: blob.type || 'application/octet-stream',
            fileName,
          };
        });
      }
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setLoadingDocKey(null);
    }
  };

  const handleSubmitFeedback = async (e: FormEvent) => {
    e.preventDefault();
    if (!driverToken || !selectedStatement) return;
    const text = feedbackText.trim();
    if (!text) {
      onNotify('請輸入反饋意見或疑問內容。', 'info');
      return;
    }
    setSubmittingFeedback(true);
    try {
      const res = await fetch(`/api/driver/statements/${encodeURIComponent(selectedStatement.id)}/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${driverToken}`,
        },
        body: JSON.stringify({ message: text }),
      });
      const parsed = await readSafeJson<{ statement?: ServiceStatement }>(res);
      if (res.status === 401) {
        onSetPortalSession(null, null);
        onNotify('登入已過期，請重新登入。', 'info');
        return;
      }
      if (!parsed.ok || !parsed.data?.statement) {
        onNotify(parsed.error || '提交反饋失敗。', 'error');
        return;
      }
      const next = parsed.data.statement;
      setStatements((prev) => prev.map((s) => (s.id === next.id ? next : s)));
      setFeedbackText('');
      onNotify('已送出反饋意見，等待財務回覆。', 'success');
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setSubmittingFeedback(false);
    }
  };

  const handleConfirmStatement = async () => {
    if (!driverToken || !selectedStatement) return;
    setConfirming(true);
    try {
      const res = await fetch(`/api/driver/statements/${encodeURIComponent(selectedStatement.id)}/confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${driverToken}`,
        },
        body: JSON.stringify({}),
      });
      const parsed = await readSafeJson<{ statement?: ServiceStatement }>(res);
      if (res.status === 401) {
        onSetPortalSession(null, null);
        onNotify('登入已過期，請重新登入。', 'info');
        return;
      }
      if (!parsed.ok || !parsed.data?.statement) {
        onNotify(parsed.error || '確認失敗。', 'error');
        return;
      }
      const next = parsed.data.statement;
      setStatements((prev) => prev.map((s) => (s.id === next.id ? next : s)));
      setConfirmStepOpen(false);
      onNotify('已確認服務費單無誤，財務將按期安排過帳。', 'success');
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setConfirming(false);
    }
  };

  const handleCopyText = async (label: string, value: string) => {
    const ok = await copyToClipboard(value);
    onNotify(ok ? `已複製${label}` : '複製失敗', ok ? 'success' : 'error');
  };

  // Unauthenticated: Unified Portal Login Gate
  if (!driverToken) {
    return (
      <section className="mx-auto max-w-md px-4 py-12 sm:px-6 animate-subtle-rise">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#0057C2]">
            <KeyRound className="h-5 w-5" />
          </div>
          <p className="mt-4 text-xs font-medium text-slate-500">{COMPANY_NAME} · 司機／車隊專區</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#0F2D59]">登入專區</h1>
          <p className="mt-1.5 text-sm text-slate-600">
            請使用公司提供的司機或車隊帳號與密碼登入，系統將自動辨識您的身分。
          </p>

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <div>
              <label htmlFor="driver-login-name" className="block text-sm font-semibold text-slate-900">
                登入帳號
              </label>
              <input
                id="driver-login-name"
                type="text"
                autoComplete="username"
                placeholder="請輸入公司配置的帳號"
                value={loginName}
                onChange={(e) => {
                  setLoginName(e.target.value);
                  setLoginError('');
                }}
                className="mt-1.5 h-12 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
              />
            </div>

            <div>
              <label htmlFor="driver-login-password" className="block text-sm font-semibold text-slate-900">
                密碼
              </label>
              <input
                id="driver-login-password"
                type="password"
                autoComplete="current-password"
                placeholder="請輸入密碼"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setLoginError('');
                }}
                className="mt-1.5 h-12 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
              />
            </div>

            {loginError && (
              <p role="alert" className="text-sm font-medium text-[#C2410C]">
                {loginError}
              </p>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="inline-flex h-12 w-full items-center justify-center rounded-lg bg-[#0057C2] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#00449E] disabled:opacity-60 cursor-pointer"
            >
              {loggingIn ? '登入中…' : '登入專區'}
            </button>
          </form>

          <p className="mt-5 text-center text-xs text-slate-500">
            尚未獲發帳號或忘記密碼？請聯絡您的招攬專員協助。
          </p>
        </div>
      </section>
    );
  }

  // Authenticated Fleet Session
  if (portalRole === 'fleet') {
    return (
      <FleetPortalView
        token={driverToken}
        initialFleet={initialFleet}
        initialAccount={initialFleetAccount}
        initialStatements={initialFleetStatements}
        onLogout={() => void handleLogout()}
        onTokenRefreshed={(nextToken) => onSetPortalSession(nextToken, 'fleet')}
        onSessionExpired={() => {
          onSetPortalSession(null, null);
          setInitialFleet(null);
          setInitialFleetAccount(null);
          setInitialFleetStatements([]);
          onNotify('登入已過期，請重新登入。', 'info');
        }}
        onNotify={onNotify}
      />
    );
  }

  const affiliation = profile ? inferAffiliationType(profile) : 'personal';
  const isFleetDriver = Boolean(profile) && affiliation === 'fleet';
  const currentTab: PortalTab = isFleetDriver ? 'profile' : activeTab;

  return (
    <section className="mx-auto max-w-6xl px-4 py-7 sm:px-6 lg:px-8 animate-subtle-rise">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <span>司機專區</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-700">{account?.loginName || ''}</span>
            {profile?.licensePlate && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono font-semibold text-[#0F2D59]">{profile.licensePlate}</span>
              </>
            )}
          </div>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-[#0F2D59]">
            {profile ? `${profile.driverName} 師傅` : '載入中…'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={loadingPortal}
            onClick={() => void fetchPortalData(driverToken)}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingPortal ? 'animate-spin' : ''}`} />
            重新整理
          </button>
          <button
            type="button"
            onClick={() => setPasswordModalOpen(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <KeyRound className="h-3.5 w-3.5" />
            修改密碼
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5" />
            登出
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="mt-5 flex items-center gap-1 border-b border-slate-200">
        {!isFleetDriver && (
          <button
            type="button"
            onClick={() => setActiveTab('statements')}
            className={`inline-flex h-11 items-center gap-2 border-b-2 px-4 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              currentTab === 'statements'
                ? 'border-[#0057C2] text-[#0057C2]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileText className="h-4 w-4" />
            服務費單
            {pendingConfirmCount > 0 && (
              <span className="font-mono text-xs text-[#EA580C] tabular-nums">
                ({pendingConfirmCount} 待確認)
              </span>
            )}
          </button>
        )}
        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          className={`inline-flex h-11 items-center gap-2 border-b-2 px-4 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            currentTab === 'profile'
              ? 'border-[#0057C2] text-[#0057C2]'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <User className="h-4 w-4" />
          我的資料
        </button>
      </div>

      {/* TAB: Service Fee Statements (hidden for fleet-affiliated drivers) */}
      {!isFleetDriver && currentTab === 'statements' && (
        <div className="mt-6">
          {/* Segmented filter */}
          <div className="mb-5 flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 p-1 w-fit">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`h-9 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                statusFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              全部 ({statements.length})
            </button>
            {DRIVER_STATEMENT_STATUS_ORDER.map((st) => {
              const count = statements.filter((s) => s.status === st).length;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`h-9 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === st
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {STATEMENT_STATUS_LABELS[st]} ({count})
                </button>
              );
            })}
          </div>

          {filteredStatements.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
              <FileText className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 text-base font-semibold text-slate-900">暫無服務費單</p>
              <p className="mt-1 text-sm text-slate-500">
                財務上傳各期服務費單 PDF 後，會顯示於此處供您查閱與確認。
              </p>
            </div>
          ) : (
            <div className="grid items-start gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
              {/* Statement List */}
              <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white overflow-hidden">
                {filteredStatements.map((stmt) => {
                  const active = stmt.id === selectedStatementId;
                  return (
                    <button
                      key={stmt.id}
                      type="button"
                      onClick={() => {
                        setSelectedStatementId(stmt.id);
                        setFeedbackText('');
                        setConfirmStepOpen(false);
                      }}
                      className={`w-full px-4 py-4 text-left transition-colors cursor-pointer ${
                        active ? 'bg-[#EFF6FF]' : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs text-slate-500 tabular-nums">
                          {stmt.id} · v{stmt.currentVersion}
                        </span>
                        <span className={`text-xs font-semibold ${getStatusColorClass(stmt.status)}`}>
                          {STATEMENT_STATUS_LABELS[stmt.status]}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-bold text-[#0F2D59]">{stmt.periodTitle}</p>
                      <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-600">
                        <span className="font-mono tabular-nums">
                          {stmt.amount ? `HK$ ${stmt.amount}` : '金額請見 PDF'}
                        </span>
                        <span className="font-mono text-slate-400 tabular-nums">
                          {formatDateTime(stmt.updatedAt).slice(0, 10)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Statement Detail */}
              {selectedStatement && (
                <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-6">
                  <div className="flex flex-col gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                        <span className="font-mono tabular-nums">{selectedStatement.id}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">第 {selectedStatement.currentVersion} 版</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatDateTime(selectedStatement.updatedAt)}
                        </span>
                      </div>
                      <h2 className="mt-1 text-xl font-bold text-[#0F2D59]">
                        {selectedStatement.periodTitle}
                      </h2>
                      {selectedStatement.amount && (
                        <p className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
                          HK$ {selectedStatement.amount}
                        </p>
                      )}
                    </div>
                    <span
                      className={`text-sm font-bold shrink-0 ${getStatusColorClass(
                        selectedStatement.status
                      )}`}
                    >
                      {STATEMENT_STATUS_LABELS[selectedStatement.status]}
                    </span>
                  </div>

                  {/* Statement PDF Actions */}
                  <div>
                    <p className="text-xs font-semibold text-slate-500">服務費單 PDF</p>
                    <div className="mt-2 flex flex-col gap-3 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">
                          {selectedStatement.currentFile.originalName}
                        </p>
                        <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                          {formatBytes(selectedStatement.currentFile.sizeBytes)} · v
                          {selectedStatement.currentVersion}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={loadingDocKey === `pdf-preview-${selectedStatement.id}`}
                          onClick={() =>
                            void openOrDownloadDoc(
                              `/api/driver/statements/${encodeURIComponent(selectedStatement.id)}/pdf`,
                              selectedStatement.currentFile.originalName,
                              `${selectedStatement.periodTitle}（v${selectedStatement.currentVersion}）`,
                              'preview',
                              `pdf-preview-${selectedStatement.id}`
                            )
                          }
                          className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          預覽
                        </button>
                        <button
                          type="button"
                          disabled={loadingDocKey === `pdf-dl-${selectedStatement.id}`}
                          onClick={() =>
                            void openOrDownloadDoc(
                              `/api/driver/statements/${encodeURIComponent(
                                selectedStatement.id
                              )}/pdf?download=1`,
                              selectedStatement.currentFile.originalName,
                              `${selectedStatement.periodTitle}（v${selectedStatement.currentVersion}）`,
                              'download',
                              `pdf-dl-${selectedStatement.id}`
                            )
                          }
                          className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0057C2] px-3.5 text-xs font-semibold text-white hover:bg-[#00449E] cursor-pointer whitespace-nowrap"
                        >
                          <Download className="h-3.5 w-3.5" />
                          下載 PDF
                        </button>
                      </div>
                    </div>

                    {selectedStatement.fileHistory.length > 1 && (
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                        <span>過往版本：</span>
                        {selectedStatement.fileHistory
                          .filter((f) => f.version !== selectedStatement.currentVersion)
                          .map((f) => (
                            <button
                              key={`${selectedStatement.id}-v${f.version}`}
                              type="button"
                              onClick={() =>
                                void openOrDownloadDoc(
                                  `/api/driver/statements/${encodeURIComponent(
                                    selectedStatement.id
                                  )}/pdf?version=${f.version ?? 1}&download=1`,
                                  f.originalName,
                                  `${selectedStatement.periodTitle}（v${f.version}）`,
                                  'download',
                                  `pdf-old-${f.version}`
                                )
                              }
                              className="font-mono font-medium text-[#0057C2] hover:underline cursor-pointer"
                            >
                              v{f.version} 下載
                            </button>
                          ))}
                      </div>
                    )}
                  </div>

                  {/* Payment Proof (if paid) */}
                  {selectedStatement.paymentProof && (
                    <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#166534]">過帳憑證（已過帳）</p>
                          <p className="mt-0.5 truncate text-sm font-semibold text-slate-900">
                            {selectedStatement.paymentProof.originalName}
                          </p>
                          <p className="mt-0.5 font-mono text-xs text-[#166534] tabular-nums">
                            過帳日期：{selectedStatement.paymentDate || formatDateTime(selectedStatement.paymentProof.uploadedAt).slice(0, 10)}
                            {selectedStatement.paymentRemark ? ` · ${selectedStatement.paymentRemark}` : ''}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              void openOrDownloadDoc(
                                `/api/driver/statements/${encodeURIComponent(
                                  selectedStatement.id
                                )}/payment-proof`,
                                selectedStatement.paymentProof!.originalName,
                                `${selectedStatement.periodTitle}｜過帳憑證`,
                                'preview',
                                `proof-preview-${selectedStatement.id}`
                              )
                            }
                            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3.5 text-xs font-semibold text-[#166534] hover:bg-emerald-50 cursor-pointer whitespace-nowrap"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            檢視
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void openOrDownloadDoc(
                                `/api/driver/statements/${encodeURIComponent(
                                  selectedStatement.id
                                )}/payment-proof?download=1`,
                                selectedStatement.paymentProof!.originalName,
                                `${selectedStatement.periodTitle}｜過帳憑證`,
                                'download',
                                `proof-dl-${selectedStatement.id}`
                              )
                            }
                            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 text-xs font-semibold text-white hover:bg-[#166534] cursor-pointer whitespace-nowrap"
                          >
                            <Download className="h-3.5 w-3.5" />
                            下載憑證
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Confirm / Feedback Actions (when not yet confirmed) */}
                  {(selectedStatement.status === 'pending_confirmation' ||
                    selectedStatement.status === 'feedback_submitted') && (
                    <div className="space-y-4 border-t border-slate-100 pt-5">
                      {!confirmStepOpen ? (
                        <button
                          type="button"
                          onClick={() => setConfirmStepOpen(true)}
                          className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#15803D] px-5 text-sm font-semibold text-white hover:bg-[#166534] cursor-pointer"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          確認第 {selectedStatement.currentVersion} 版單據無誤
                        </button>
                      ) : (
                        <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 space-y-3">
                          <p className="text-sm font-semibold text-[#166534]">
                            確定「{selectedStatement.periodTitle}（v{selectedStatement.currentVersion}）」內容無誤？確認後財務會按期過帳。
                          </p>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={confirming}
                              onClick={() => void handleConfirmStatement()}
                              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#15803D] px-4 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 cursor-pointer"
                            >
                              {confirming ? '確認中…' : '確定送出'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmStepOpen(false)}
                              className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              取消
                            </button>
                          </div>
                        </div>
                      )}

                      <form onSubmit={handleSubmitFeedback} className="space-y-2.5">
                        <label
                          htmlFor="driver-feedback-text"
                          className="flex items-center gap-1.5 text-sm font-semibold text-slate-900"
                        >
                          <MessageSquare className="h-4 w-4 text-[#EA580C]" />
                          如對金額或明細有疑問，請填寫反饋意見
                        </label>
                        <textarea
                          id="driver-feedback-text"
                          rows={3}
                          placeholder="例如：12月15日車次少算一程，請協助核對。"
                          value={feedbackText}
                          onChange={(e) => setFeedbackText(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
                        />
                        <button
                          type="submit"
                          disabled={submittingFeedback || !feedbackText.trim()}
                          className="inline-flex h-10 items-center justify-center rounded-lg border border-[#EA580C] bg-[#FFF7ED] px-4 text-xs font-semibold text-[#9A3412] hover:bg-[#FFEDD5] disabled:opacity-50 cursor-pointer"
                        >
                          {submittingFeedback ? '送出中…' : '送出反饋意見'}
                        </button>
                      </form>
                    </div>
                  )}

                  {/* Chronological Messages */}
                  <div className="border-t border-slate-100 pt-5">
                    <p className="text-xs font-semibold text-slate-500">對帳紀錄</p>
                    <ol className="mt-3 space-y-3">
                      {selectedStatement.messages.map((msg) => {
                        const isDriver = msg.role === 'driver';
                        return (
                          <li
                            key={msg.id}
                            className={`rounded-xl border p-3.5 ${
                              isDriver
                                ? 'border-[#FED7AA] bg-[#FFF7ED]'
                                : 'border-slate-200 bg-[#F8FAFC]'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span
                                className={`font-semibold ${
                                  isDriver ? 'text-[#9A3412]' : 'text-[#0F2D59]'
                                }`}
                              >
                                {isDriver ? '我' : '財務專員'} · {ACTION_LABELS[msg.action]}
                                {msg.version ? `（v${msg.version}）` : ''}
                              </span>
                              <span className="font-mono text-slate-400 tabular-nums">
                                {formatDateTime(msg.createdAt)}
                              </span>
                            </div>
                            <p className="mt-1.5 whitespace-pre-wrap text-sm text-slate-800">
                              {msg.text}
                            </p>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB: Read-Only Profile */}
      {currentTab === 'profile' && profile && (
        <div className="mt-6 space-y-6">
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 py-3 text-xs text-slate-600 space-y-1">
            <p>以下為您登記時的資料（僅供檢視）。如需更改，請聯絡後台專員協助修改。</p>
            {isFleetDriver && (
              <p className="font-semibold text-[#0F2D59]">
                您屬於車隊管理，服務費單由所屬車隊統一提供。
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <dl className="divide-y divide-slate-200">
              <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                <dt className="text-sm text-slate-500">案件編號</dt>
                <dd className="font-mono text-sm font-semibold text-[#0F2D59] tabular-nums">
                  {profile.id}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                <dt className="text-sm text-slate-500">姓名</dt>
                <dd className="text-sm font-semibold text-slate-900">{profile.driverName}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                <dt className="text-sm text-slate-500">主要聯絡號碼</dt>
                <dd className="font-mono text-sm text-slate-900 tabular-nums">{profile.phone}</dd>
              </div>
              {profile.secondaryPhone && (
                <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                  <dt className="text-sm text-slate-500">副聯絡號碼</dt>
                  <dd className="font-mono text-sm text-slate-900 tabular-nums">
                    {profile.secondaryPhone}
                  </dd>
                </div>
              )}
              <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                <dt className="text-sm text-slate-500">車牌號碼</dt>
                <dd className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                  {profile.licensePlate}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                <dt className="text-sm text-slate-500">所屬類別</dt>
                <dd className="text-sm text-slate-900">
                  {AFFILIATION_LABELS[affiliation]}
                  {affiliation === 'fleet' && profile.fleetName ? `（${profile.fleetName}）` : ''}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                <dt className="text-sm text-slate-500">車輛類型</dt>
                <dd className="text-sm font-semibold text-[#0057C2]">{profile.vehicleType}</dd>
              </div>
              <div className="flex items-start justify-between gap-4 px-5 py-3.5">
                <dt className="shrink-0 text-sm text-slate-500">熟悉行政區</dt>
                <dd className="text-right text-sm text-slate-900">
                  {profile.familiarDistricts && profile.familiarDistricts.length > 0
                    ? profile.familiarDistricts.join('、')
                    : '未填寫'}
                </dd>
              </div>
              {profile.assignedDistricts && profile.assignedDistricts.length > 0 && (
                <div className="flex items-start justify-between gap-4 px-5 py-3.5">
                  <dt className="shrink-0 text-sm text-slate-500">現時負責行政區</dt>
                  <dd className="text-right text-sm font-semibold text-[#0F2D59]">
                    {profile.assignedDistricts.join('、')}
                  </dd>
                </div>
              )}
              <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                <dt className="text-sm text-slate-500">服務費結算方式</dt>
                <dd className="text-sm text-slate-900">
                  {profile.settlementMethod
                    ? SETTLEMENT_LABELS[profile.settlementMethod]
                    : affiliation === 'fleet'
                      ? SETTLEMENT_LABELS.fleet_managed
                      : '未指定'}
                </dd>
              </div>
              {profile.settlementMethod === 'bank_transfer' && (
                <>
                  <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                    <dt className="text-sm text-slate-500">銀行名稱</dt>
                    <dd className="text-sm text-slate-900">{profile.bankName || '未填寫'}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                    <dt className="text-sm text-slate-500">戶口名稱</dt>
                    <dd className="text-sm text-slate-900">{profile.bankAccountName || '未填寫'}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                    <dt className="text-sm text-slate-500">戶口號碼</dt>
                    <dd className="font-mono text-sm text-slate-900 tabular-nums">
                      {profile.bankAccountNumber || '未填寫'}
                    </dd>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                <dt className="text-sm text-slate-500">身份證號碼</dt>
                <dd className="font-mono text-sm text-slate-900 tabular-nums">
                  {profile.idNumber || '未填寫'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                <dt className="text-sm text-slate-500">拼多多 UID</dt>
                <dd className="font-mono text-sm font-semibold text-[#0F2D59] tabular-nums">
                  {profile.pddUid}
                </dd>
              </div>
            </dl>
          </div>

          {/* App Credentials */}
          {(secondAppConfig.enabled && (profile.hkzmAccount || profile.hkzmTempPassword)) ||
          (showThirdApp && (profile.thirdAppAccount || profile.thirdAppTempPassword)) ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
              <h2 className="text-base font-bold text-[#0F2D59]">已開通配送 App 帳號</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {secondAppConfig.enabled && (profile.hkzmAccount || profile.hkzmTempPassword) && (
                  <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-2">
                    <p className="text-xs font-bold text-[#0F2D59]">{secondAppConfig.name}</p>
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="font-mono text-slate-900 truncate">{profile.hkzmAccount || '—'}</span>
                      {profile.hkzmAccount && (
                        <button
                          type="button"
                          onClick={() => void handleCopyText('帳號', profile.hkzmAccount)}
                          className="inline-flex h-8 shrink-0 items-center gap-1 rounded border border-slate-200 bg-white px-2 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <ClipboardCopy className="h-3 w-3" />
                          複製
                        </button>
                      )}
                    </div>
                    {profile.hkzmTempPassword && (
                      <p className="font-mono text-xs text-slate-600">
                        初始密碼：{profile.hkzmTempPassword}
                      </p>
                    )}
                  </div>
                )}
                {showThirdApp && (profile.thirdAppAccount || profile.thirdAppTempPassword) && (
                  <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-2">
                    <p className="text-xs font-bold text-[#0F2D59]">{thirdAppConfig.name}</p>
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="font-mono text-slate-900 truncate">{profile.thirdAppAccount || '—'}</span>
                      {profile.thirdAppAccount && (
                        <button
                          type="button"
                          onClick={() => void handleCopyText('帳號', profile.thirdAppAccount)}
                          className="inline-flex h-8 shrink-0 items-center gap-1 rounded border border-slate-200 bg-white px-2 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <ClipboardCopy className="h-3 w-3" />
                          複製
                        </button>
                      )}
                    </div>
                    {profile.thirdAppTempPassword && (
                      <p className="font-mono text-xs text-slate-600">
                        初始密碼：{profile.thirdAppTempPassword}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {/* Uploaded Photos (ID / Bank Card) */}
          {(profile.hasIdPhoto || profile.hasBankCardPhoto) && (
            <div className="grid gap-4 sm:grid-cols-2">
              {profile.hasIdPhoto && (
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-semibold text-slate-500">身份證相片</p>
                  {idPhotoUrl ? (
                    <img
                      src={idPhotoUrl}
                      alt="已上傳的身份證相片"
                      className="mt-2.5 h-48 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] object-contain"
                    />
                  ) : (
                    <p className="mt-3 text-xs text-slate-400">載入相片中…</p>
                  )}
                </div>
              )}
              {profile.hasBankCardPhoto && (
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-semibold text-slate-500">銀行咭相片</p>
                  {bankCardPhotoUrl ? (
                    <img
                      src={bankCardPhotoUrl}
                      alt="已上傳的銀行咭相片"
                      className="mt-2.5 h-48 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] object-contain"
                    />
                  ) : (
                    <p className="mt-3 text-xs text-slate-400">載入相片中…</p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Document Preview Modal */}
      {previewDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={previewDoc.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
          onClick={clearPreviewDoc}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
              <p className="truncate text-sm font-bold text-[#0F2D59]">{previewDoc.title}</p>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewDoc.url}
                  download={previewDoc.fileName}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0057C2] px-3 text-xs font-semibold text-white hover:bg-[#00449E]"
                >
                  <Download className="h-3.5 w-3.5" />
                  下載
                </a>
                <button
                  type="button"
                  onClick={clearPreviewDoc}
                  className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  關閉
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-[#F8FAFC] p-3">
              {previewDoc.mimeType.startsWith('image/') ? (
                <img
                  src={previewDoc.url}
                  alt={previewDoc.title}
                  className="mx-auto max-h-[76vh] w-auto rounded-lg border border-slate-200 object-contain bg-white"
                />
              ) : (
                <iframe
                  src={previewDoc.url}
                  title={previewDoc.title}
                  className="h-[76vh] w-full rounded-lg border border-slate-200 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {passwordModalOpen && (
        <ChangePasswordModal
          token={driverToken}
          loginName={account?.loginName || ''}
          roleLabel="司機帳號"
          onClose={() => setPasswordModalOpen(false)}
          onTokenRefreshed={(nextToken, role) => onSetPortalSession(nextToken, role)}
          onSessionExpired={() => {
            setPasswordModalOpen(false);
            onSetPortalSession(null, null);
            onNotify('登入已過期，請重新登入。', 'info');
          }}
          onNotify={onNotify}
        />
      )}
    </section>
  );
}
