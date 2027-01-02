import {
  Building2,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  KeyRound,
  LogOut,
  MessageSquare,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatBytes, formatDateTime } from '../lib/storage';
import {
  COMPANY_NAME,
  FLEET_PAYMENT_METHOD_LABELS,
  FLEET_STATEMENT_STATUS_ORDER,
  FLEET_STATUS_LABELS,
  FleetAccountSummary,
  FleetApplication,
  ServiceStatement,
  STATEMENT_STATUS_LABELS,
  StatementMessageAction,
  StatementStatus,
} from '../types/onboarding';

import ChangePasswordModal from './ChangePasswordModal';

interface FleetPortalViewProps {
  token: string;
  initialFleet?: FleetApplication | null;
  initialAccount?: FleetAccountSummary | null;
  initialStatements?: ServiceStatement[];
  onLogout: () => void;
  onTokenRefreshed?: (nextToken: string) => void;
  onSessionExpired: () => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

type FleetTab = 'statements' | 'profile';
type StatementFilter = 'all' | StatementStatus;

const ACTION_LABELS: Record<StatementMessageAction, string> = {
  uploaded: '上傳單據',
  feedback: '車隊反饋',
  replied: '財務回覆',
  pdf_updated: '更新 PDF',
  confirmed: '確認單據',
  invoice_uploaded: '上傳發票',
  paid: '已過帳',
};

function getStatusColorClass(status: StatementStatus): string {
  if (status === 'paid') return 'text-[#15803D]';
  if (status === 'feedback_submitted') return 'text-[#EA580C]';
  if (status === 'confirmed_pending_invoice') return 'text-[#0F2D59]';
  if (status === 'invoice_uploaded_pending_payout') return 'text-[#0057C2]';
  return 'text-[#0057C2]';
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('讀取檔案失敗。'));
    reader.readAsDataURL(file);
  });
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

export default function FleetPortalView({
  token,
  initialFleet = null,
  initialAccount = null,
  initialStatements = [],
  onLogout,
  onTokenRefreshed,
  onSessionExpired,
  onNotify,
}: FleetPortalViewProps) {
  const [fleet, setFleet] = useState<FleetApplication | null>(initialFleet);
  const [account, setAccount] = useState<FleetAccountSummary | null>(initialAccount);
  const [statements, setStatements] = useState<ServiceStatement[]>(initialStatements);
  const [loading, setLoading] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);

  const [tab, setTab] = useState<FleetTab>('statements');
  const [statusFilter, setStatusFilter] = useState<StatementFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(() => initialStatements[0]?.id ?? null);

  // Feedback & Confirm state
  const [feedbackText, setFeedbackText] = useState('');
  const [submittingFeedback, setSubmittingFeedback] = useState(false);
  const [confirmingStep, setConfirmingStep] = useState(false);
  const [confirming, setConfirming] = useState(false);

  // Invoice upload state
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [invoiceRemark, setInvoiceRemark] = useState('');
  const [uploadingInvoice, setUploadingInvoice] = useState(false);
  const invoiceFileRef = useRef<HTMLInputElement | null>(null);

  // Document preview modal
  const [previewDoc, setPreviewDoc] = useState<{
    title: string;
    url: string;
    mimeType: string;
    fileName: string;
  } | null>(null);

  const clearPreviewDoc = () => {
    setPreviewDoc((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
  };

  useEffect(() => {
    return () => {
      if (previewDoc) URL.revokeObjectURL(previewDoc.url);
    };
  }, [previewDoc]);

  const fetchFleetData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/fleet/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      const parsed = await readSafeJson<{
        fleet?: FleetApplication;
        account?: FleetAccountSummary;
        statements?: ServiceStatement[];
      }>(res);
      if (!parsed.ok || !parsed.data?.fleet) {
        onNotify(parsed.error || '讀取車隊資料失敗。', 'error');
        return;
      }
      setFleet(parsed.data.fleet);
      setAccount(parsed.data.account ?? null);
      const list = parsed.data.statements ?? [];
      setStatements(list);
      setSelectedId((prev) => (prev && list.some((s) => s.id === prev) ? prev : list[0]?.id ?? null));
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setLoading(false);
    }
  }, [token, onNotify, onSessionExpired]);

  useEffect(() => {
    if (!initialFleet) {
      void fetchFleetData();
    }
  }, [initialFleet, fetchFleetData]);

  const selected = useMemo(
    () => statements.find((s) => s.id === selectedId) ?? null,
    [statements, selectedId]
  );

  useEffect(() => {
    if (selected) {
      setFeedbackText('');
      setConfirmingStep(false);
      setInvoiceFile(null);
      setInvoiceRemark(selected.invoiceRemark || '');
    }
  }, [selected?.id, selected?.updatedAt]);

  const filtered = useMemo(() => {
    if (statusFilter === 'all') return statements;
    return statements.filter((s) => s.status === statusFilter);
  }, [statements, statusFilter]);

  const updateStatementInList = (next: ServiceStatement) => {
    setStatements((prev) => {
      const updated = prev.map((s) => (s.id === next.id ? next : s));
      updated.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return updated;
    });
  };

  const openOrDownloadDoc = async (
    endpoint: string,
    fileName: string,
    title: string,
    mode: 'preview' | 'download'
  ) => {
    try {
      const res = await fetch(endpoint, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      if (!res.ok) {
        const err = await readSafeJson(res);
        onNotify(err.error || '讀取檔案失敗。', 'error');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      if (mode === 'download') {
        const a = document.createElement('a');
        a.href = url;
        a.setAttribute('download', fileName);
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      } else {
        setPreviewDoc((prev) => {
          if (prev) URL.revokeObjectURL(prev.url);
          return { title, url, mimeType: blob.type || 'application/octet-stream', fileName };
        });
      }
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    }
  };

  const handleSubmitFeedback = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected || !feedbackText.trim()) return;
    setSubmittingFeedback(true);
    try {
      const res = await fetch(`/api/fleet/statements/${encodeURIComponent(selected.id)}/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: feedbackText.trim() }),
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      const parsed = await readSafeJson<{ statement?: ServiceStatement }>(res);
      if (!parsed.ok || !parsed.data?.statement) {
        onNotify(parsed.error || '送出反饋失敗。', 'error');
        return;
      }
      updateStatementInList(parsed.data.statement);
      setFeedbackText('');
      onNotify('已送出反饋意見，等待財務回覆。', 'success');
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setSubmittingFeedback(false);
    }
  };

  const handleConfirmStatement = async () => {
    if (!selected) return;
    setConfirming(true);
    try {
      const res = await fetch(`/api/fleet/statements/${encodeURIComponent(selected.id)}/confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      const parsed = await readSafeJson<{ statement?: ServiceStatement }>(res);
      if (!parsed.ok || !parsed.data?.statement) {
        onNotify(parsed.error || '確認單據失敗。', 'error');
        return;
      }
      updateStatementInList(parsed.data.statement);
      setConfirmingStep(false);
      onNotify('已確認服務費單，請接著上傳發票。', 'success');
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setConfirming(false);
    }
  };

  const handlePickInvoice = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const validMime = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type);
    const validExt = /\.(pdf|jpe?g|png|webp)$/i.test(file.name);
    if (!validMime && !validExt) {
      onNotify('發票僅支援 PDF、JPG、PNG 或 WebP 格式。', 'error');
      if (invoiceFileRef.current) invoiceFileRef.current.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      onNotify('發票檔案大小不可超過 10 MB。', 'error');
      if (invoiceFileRef.current) invoiceFileRef.current.value = '';
      return;
    }
    setInvoiceFile(file);
  };

  const handleUploadInvoice = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected || !invoiceFile) {
      onNotify('請先選擇發票檔案（PDF／JPG／PNG／WebP）。', 'info');
      return;
    }
    setUploadingInvoice(true);
    try {
      const fileDataUrl = await readFileAsDataUrl(invoiceFile);
      const res = await fetch(`/api/fleet/statements/${encodeURIComponent(selected.id)}/invoice`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fileName: invoiceFile.name,
          fileDataUrl,
          remark: invoiceRemark.trim(),
        }),
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      const parsed = await readSafeJson<{ statement?: ServiceStatement }>(res);
      if (!parsed.ok || !parsed.data?.statement) {
        onNotify(parsed.error || '上傳發票失敗。', 'error');
        return;
      }
      updateStatementInList(parsed.data.statement);
      setInvoiceFile(null);
      if (invoiceFileRef.current) invoiceFileRef.current.value = '';
      onNotify('已上傳發票，等待我司財務核對過帳。', 'success');
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setUploadingInvoice(false);
    }
  };

  const canInteractWithReview =
    selected &&
    (selected.status === 'pending_confirmation' || selected.status === 'feedback_submitted');

  const canUploadInvoice =
    selected &&
    (selected.status === 'confirmed_pending_invoice' ||
      selected.status === 'invoice_uploaded_pending_payout');

  return (
    <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="mb-6 flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Building2 className="h-3.5 w-3.5 text-[#0057C2]" />
            <span>{COMPANY_NAME}</span>
            <span aria-hidden="true">·</span>
            <span>車隊專區</span>
            {account && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{account.loginName}</span>
              </>
            )}
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#0F2D59] sm:text-3xl">
            {fleet ? `${fleet.companyName}（${fleet.shortName}）` : '車隊服務費單專區'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setTab('statements')}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'statements' ? 'bg-white text-[#0F2D59] shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              服務費單（{statements.length}）
            </button>
            <button
              type="button"
              onClick={() => setTab('profile')}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'profile' ? 'bg-white text-[#0F2D59] shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="h-3.5 w-3.5" />
              車隊資料
            </button>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchFleetData()}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            重新整理
          </button>

          <button
            type="button"
            onClick={() => setPasswordModalOpen(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
          >
            <KeyRound className="h-3.5 w-3.5" />
            修改密碼
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            登出
          </button>
        </div>
      </div>

      {/* Tab: Fleet Profile (Read-only) */}
      {tab === 'profile' && fleet && (
        <div className="max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-5">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <p className="font-mono text-xs text-slate-500 tabular-nums">{fleet.id}</p>
              <h2 className="mt-1 text-lg font-bold text-[#0F2D59]">{fleet.companyName}</h2>
            </div>
            <span className="text-xs font-semibold text-[#0057C2]">
              {FLEET_STATUS_LABELS[fleet.status]}
            </span>
          </div>

          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-slate-500">車隊簡稱</dt>
              <dd className="mt-1 font-medium text-slate-900">{fleet.shortName}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">聯絡人</dt>
              <dd className="mt-1 font-medium text-slate-900">{fleet.contactName}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">聯絡電話</dt>
              <dd className="mt-1 font-mono font-medium text-slate-900 tabular-nums">{fleet.phone}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">最後更新</dt>
              <dd className="mt-1 font-mono text-xs text-slate-700 tabular-nums">
                {formatDateTime(fleet.updatedAt)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">支付方式</dt>
              <dd className="mt-1 font-semibold text-[#0F2D59]">
                {fleet.paymentMethod ? FLEET_PAYMENT_METHOD_LABELS[fleet.paymentMethod] : '未指定'}
              </dd>
            </div>
            {fleet.paymentMethod === 'bank_transfer' && (
              <>
                <div>
                  <dt className="text-xs text-slate-500">銀行名稱</dt>
                  <dd className="mt-1 font-medium text-slate-900">{fleet.bankName || '未填寫'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">戶口名稱</dt>
                  <dd className="mt-1 font-medium text-slate-900">
                    {fleet.bankAccountName || '未填寫'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">戶口號碼</dt>
                  <dd className="mt-1 font-mono font-medium text-slate-900 tabular-nums">
                    {fleet.bankAccountNumber || '未填寫'}
                  </dd>
                </div>
              </>
            )}
          </dl>

          {/* Read-only BR & Bank Proof Documents */}
          <div className="space-y-3 border-t border-slate-100 pt-4">
            <p className="text-xs font-bold text-[#0F2D59]">已登記附件（唯讀）</p>

            <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-800">商業登記證（BR）</p>
                <p className="mt-0.5 truncate text-xs text-slate-600">
                  {fleet.brDocument
                    ? `${fleet.brDocument.originalName}（${formatBytes(fleet.brDocument.sizeBytes)}）`
                    : '尚未上傳'}
                </p>
              </div>
              {fleet.brDocument && (
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void openOrDownloadDoc(
                        '/api/fleet/br',
                        fleet.brDocument!.originalName,
                        `${fleet.shortName} · 商業登記證（BR）`,
                        'preview'
                      )
                    }
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    預覽
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void openOrDownloadDoc(
                        '/api/fleet/br?download=1',
                        fleet.brDocument!.originalName,
                        `${fleet.shortName} · 商業登記證（BR）`,
                        'download'
                      )
                    }
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#0057C2] px-3 text-xs font-semibold text-white hover:bg-[#00449E] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    下載
                  </button>
                </div>
              )}
            </div>

            {(fleet.paymentMethod === 'bank_transfer' || fleet.bankProofDocument) && (
              <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800">銀行證明相片</p>
                  <p className="mt-0.5 truncate text-xs text-slate-600">
                    {fleet.bankProofDocument
                      ? `${fleet.bankProofDocument.originalName}（${formatBytes(fleet.bankProofDocument.sizeBytes)}）`
                      : '尚未上傳'}
                  </p>
                </div>
                {fleet.bankProofDocument && (
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void openOrDownloadDoc(
                          '/api/fleet/bank-proof',
                          fleet.bankProofDocument!.originalName,
                          `${fleet.shortName} · 銀行證明相片`,
                          'preview'
                        )
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      預覽
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void openOrDownloadDoc(
                          '/api/fleet/bank-proof?download=1',
                          fleet.bankProofDocument!.originalName,
                          `${fleet.shortName} · 銀行證明相片`,
                          'download'
                        )
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#0057C2] px-3 text-xs font-semibold text-white hover:bg-[#00449E] cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      下載
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {fleet.specialistNote && (
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 text-xs">
              <p className="font-semibold text-[#0F2D59]">專員備註</p>
              <p className="mt-1 whitespace-pre-wrap text-slate-700">{fleet.specialistNote}</p>
            </div>
          )}

          <p className="text-xs text-slate-500">
            此頁面僅供檢視；如需更新公司資料、支付帳戶或補傳 BR，請直接聯絡我司專員協助修改。
          </p>
        </div>
      )}

      {/* Tab: Fleet Statements + Invoice Upload */}
      {tab === 'statements' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 w-fit">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`h-8 rounded-md px-3 text-xs font-medium whitespace-nowrap cursor-pointer ${
                statusFilter === 'all' ? 'bg-white text-slate-900 shadow-sm font-semibold' : 'text-slate-600'
              }`}
            >
              全部 ({statements.length})
            </button>
            {FLEET_STATEMENT_STATUS_ORDER.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`h-8 rounded-md px-3 text-xs font-medium whitespace-nowrap cursor-pointer ${
                  statusFilter === st ? 'bg-white text-slate-900 shadow-sm font-semibold' : 'text-slate-600'
                }`}
              >
                {STATEMENT_STATUS_LABELS[st]}
              </button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
              <FileText className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 text-base font-semibold text-slate-900">目前沒有服務費單</p>
              <p className="mt-1 text-sm text-slate-500">財務上傳新一期服務費單後會顯示於此。</p>
            </div>
          ) : (
            <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_440px]">
              <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                <table className="w-full min-w-[540px] text-left text-sm">
                  <thead className="border-b border-slate-200 bg-[#F8FAFC] text-xs font-semibold text-slate-500">
                    <tr>
                      <th className="px-4 py-3">單號 / 期數</th>
                      <th className="px-4 py-3 text-right">金額</th>
                      <th className="px-4 py-3">版本</th>
                      <th className="px-4 py-3">狀態</th>
                      <th className="px-4 py-3 text-right">更新時間</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map((stmt) => {
                      const active = stmt.id === selectedId;
                      return (
                        <tr
                          key={stmt.id}
                          onClick={() => setSelectedId(stmt.id)}
                          className={`cursor-pointer transition-colors ${
                            active ? 'bg-[#EFF6FF]' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="px-4 py-3">
                            <p className="font-mono text-xs text-slate-500 tabular-nums">{stmt.id}</p>
                            <p className="font-semibold text-[#0F2D59]">{stmt.periodTitle}</p>
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-900 tabular-nums">
                            {stmt.amount ? `HK$ ${stmt.amount}` : '—'}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">
                            v{stmt.currentVersion}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className={`text-xs font-semibold ${getStatusColorClass(stmt.status)}`}>
                              {STATEMENT_STATUS_LABELS[stmt.status]}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                            {formatDateTime(stmt.updatedAt).slice(5, 16)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {selected && (
                <aside className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 xl:sticky xl:top-24">
                  <div className="border-b border-slate-100 pb-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-xs text-slate-500 tabular-nums">{selected.id}</p>
                        <h2 className="mt-0.5 text-lg font-bold text-[#0F2D59]">
                          {selected.periodTitle}
                        </h2>
                      </div>
                      <span className={`text-xs font-semibold ${getStatusColorClass(selected.status)}`}>
                        {STATEMENT_STATUS_LABELS[selected.status]}
                      </span>
                    </div>
                    {selected.amount && (
                      <p className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                        應付金額：HK$ {selected.amount}
                      </p>
                    )}
                  </div>

                  {/* Statement PDF */}
                  <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#0F2D59]">
                        服務費單 PDF（v{selected.currentVersion}）
                      </span>
                      <span className="font-mono text-slate-500 tabular-nums">
                        {formatBytes(selected.currentFile.sizeBytes)}
                      </span>
                    </div>
                    <p className="truncate text-slate-600">{selected.currentFile.originalName}</p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void openOrDownloadDoc(
                            `/api/fleet/statements/${encodeURIComponent(selected.id)}/pdf`,
                            selected.currentFile.originalName,
                            `${selected.periodTitle}（v${selected.currentVersion}）`,
                            'preview'
                          )
                        }
                        className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0057C2] px-3 text-xs font-semibold text-white hover:bg-[#00449E] cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        預覽 PDF
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void openOrDownloadDoc(
                            `/api/fleet/statements/${encodeURIComponent(selected.id)}/pdf?download=1`,
                            selected.currentFile.originalName,
                            selected.periodTitle,
                            'download'
                          )
                        }
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        下載
                      </button>
                    </div>
                    {selected.fileHistory.length > 1 && (
                      <div className="border-t border-slate-200 pt-2">
                        <p className="text-[11px] text-slate-500 mb-1">歷史版本</p>
                        <div className="flex flex-wrap gap-1.5">
                          {selected.fileHistory.map((f) => (
                            <button
                              key={f.version}
                              type="button"
                              onClick={() =>
                                void openOrDownloadDoc(
                                  `/api/fleet/statements/${encodeURIComponent(selected.id)}/pdf?version=${f.version ?? 1}`,
                                  f.originalName,
                                  `${selected.periodTitle}（v${f.version ?? 1}）`,
                                  'preview'
                                )
                              }
                              className="rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-700 hover:border-[#0057C2] cursor-pointer"
                            >
                              v{f.version ?? 1}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Step 1: Confirm or Feedback */}
                  {canInteractWithReview && (
                    <div className="space-y-3 border-t border-slate-100 pt-3">
                      {!confirmingStep ? (
                        <button
                          type="button"
                          onClick={() => setConfirmingStep(true)}
                          className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[#15803D] px-4 text-xs font-semibold text-white hover:bg-[#166534] cursor-pointer"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          確認服務費單無誤（下一步上傳發票）
                        </button>
                      ) : (
                        <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3 text-xs space-y-2">
                          <p className="font-semibold text-[#166534]">
                            確定第 v{selected.currentVersion} 版金額與內容無誤？確認後請上傳發票。
                          </p>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={confirming}
                              onClick={() => void handleConfirmStatement()}
                              className="h-8 flex-1 rounded-lg bg-[#15803D] text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 cursor-pointer"
                            >
                              {confirming ? '處理中…' : '確認無誤'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmingStep(false)}
                              className="h-8 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-700 cursor-pointer"
                            >
                              取消
                            </button>
                          </div>
                        </div>
                      )}

                      <form onSubmit={handleSubmitFeedback} className="space-y-2">
                        <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                          <MessageSquare className="h-3.5 w-3.5" />
                          對單據有疑問？提交反饋意見
                        </label>
                        <textarea
                          rows={2}
                          placeholder="請說明需核對或調整之項目…"
                          value={feedbackText}
                          onChange={(e) => setFeedbackText(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
                        />
                        <button
                          type="submit"
                          disabled={submittingFeedback || !feedbackText.trim()}
                          className="h-9 w-full rounded-lg border border-[#EA580C] bg-[#FFF7ED] text-xs font-semibold text-[#C2410C] hover:bg-[#FFEDD5] disabled:opacity-50 cursor-pointer"
                        >
                          {submittingFeedback ? '送出中…' : '提交反饋給財務'}
                        </button>
                      </form>
                    </div>
                  )}

                  {/* Step 2: Fleet Invoice Upload & Preview */}
                  {(canUploadInvoice || selected.invoice) && (
                    <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#0F2D59]">車隊發票</span>
                        <span className="text-[11px] font-medium text-slate-500">
                          {selected.invoice ? '已上傳' : '待上傳'}
                        </span>
                      </div>

                      {selected.invoice && (
                        <div className="space-y-2 border-b border-slate-200 pb-2.5">
                          <p className="truncate font-medium text-slate-800">
                            {selected.invoice.originalName}（{formatBytes(selected.invoice.sizeBytes)}）
                          </p>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                void openOrDownloadDoc(
                                  `/api/fleet/statements/${encodeURIComponent(selected.id)}/invoice`,
                                  selected.invoice!.originalName,
                                  `${selected.periodTitle} · 發票`,
                                  'preview'
                                )
                              }
                              className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              預覽發票
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void openOrDownloadDoc(
                                  `/api/fleet/statements/${encodeURIComponent(selected.id)}/invoice?download=1`,
                                  selected.invoice!.originalName,
                                  `${selected.periodTitle} · 發票`,
                                  'download'
                                )
                              }
                              className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              <Download className="h-3.5 w-3.5" />
                              下載
                            </button>
                          </div>
                        </div>
                      )}

                      {canUploadInvoice && (
                        <form onSubmit={handleUploadInvoice} className="space-y-2">
                          <label className="flex min-h-[68px] cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2.5 text-center hover:border-[#0057C2]">
                            <Upload className="h-4 w-4 text-[#0057C2]" />
                            <span className="mt-1 font-semibold text-slate-800">
                              {invoiceFile
                                ? `${invoiceFile.name} (${formatBytes(invoiceFile.size)})`
                                : selected.invoice
                                  ? '點擊重新上傳發票'
                                  : '點擊上傳發票（PDF／JPG／PNG／WebP）'}
                            </span>
                            <input
                              ref={invoiceFileRef}
                              type="file"
                              accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp"
                              onChange={handlePickInvoice}
                              className="sr-only"
                            />
                          </label>
                          <input
                            type="text"
                            placeholder="發票編號或備註（選填）"
                            value={invoiceRemark}
                            onChange={(e) => setInvoiceRemark(e.target.value)}
                            className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
                          />
                          <button
                            type="submit"
                            disabled={uploadingInvoice || !invoiceFile}
                            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#0057C2] px-3 text-xs font-semibold text-white hover:bg-[#00449E] disabled:opacity-50 cursor-pointer"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            {uploadingInvoice ? '上傳中…' : selected.invoice ? '更新發票' : '送出發票給財務'}
                          </button>
                        </form>
                      )}
                    </div>
                  )}

                  {/* Step 3: Payment Proof */}
                  {selected.paymentProof && (
                    <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#166534]">已過帳憑證</span>
                        {selected.paymentDate && (
                          <span className="font-mono text-[#166534] tabular-nums">
                            {selected.paymentDate}
                          </span>
                        )}
                      </div>
                      <p className="truncate text-[#166534]">{selected.paymentProof.originalName}</p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void openOrDownloadDoc(
                              `/api/fleet/statements/${encodeURIComponent(selected.id)}/payment-proof`,
                              selected.paymentProof!.originalName,
                              `${selected.periodTitle} · 過帳憑證`,
                              'preview'
                            )
                          }
                          className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-[#15803D] px-3 text-xs font-semibold text-white hover:bg-[#166534] cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          預覽憑證
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void openOrDownloadDoc(
                              `/api/fleet/statements/${encodeURIComponent(selected.id)}/payment-proof?download=1`,
                              selected.paymentProof!.originalName,
                              `${selected.periodTitle} · 過帳憑證`,
                              'download'
                            )
                          }
                          className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-[#BBF7D0] bg-white px-3 text-xs font-semibold text-[#166534] hover:bg-[#DCFCE7] cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                          下載
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Timeline */}
                  <div className="border-t border-slate-100 pt-3">
                    <p className="text-xs font-semibold text-slate-500">往來紀錄</p>
                    <ol className="mt-2 max-h-56 space-y-2 overflow-y-auto pr-1">
                      {selected.messages.map((msg) => (
                        <li
                          key={msg.id}
                          className={`rounded-lg border p-2.5 text-xs ${
                            msg.role === 'fleet'
                              ? 'border-[#FED7AA] bg-[#FFF7ED]'
                              : 'border-slate-200 bg-[#F8FAFC]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`font-semibold ${
                                msg.role === 'fleet' ? 'text-[#9A3412]' : 'text-[#0F2D59]'
                              }`}
                            >
                              {msg.role === 'fleet' ? '車隊' : '財務'} · {ACTION_LABELS[msg.action]}
                              {msg.version ? `（v${msg.version}）` : ''}
                            </span>
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {formatDateTime(msg.createdAt).slice(5)}
                            </span>
                          </div>
                          <p className="mt-1 whitespace-pre-wrap text-slate-800">{msg.text}</p>
                        </li>
                      ))}
                    </ol>
                  </div>
                </aside>
              )}
            </div>
          )}
        </div>
      )}

      {/* Preview Modal */}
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
                  className="mx-auto max-h-[76vh] w-auto rounded-lg border border-slate-200 bg-white object-contain"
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
          token={token}
          loginName={account?.loginName || ''}
          roleLabel="車隊帳號"
          onClose={() => setPasswordModalOpen(false)}
          onTokenRefreshed={(nextToken) => onTokenRefreshed?.(nextToken)}
          onSessionExpired={() => {
            setPasswordModalOpen(false);
            onSessionExpired();
          }}
          onNotify={onNotify}
        />
      )}
    </section>
  );
}
