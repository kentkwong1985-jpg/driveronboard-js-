import {
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatBytes, formatDateTime } from '../lib/storage';
import {
  DRIVER_STATEMENT_STATUS_ORDER,
  DriverApplication,
  FLEET_STATEMENT_STATUS_ORDER,
  FleetApplication,
  inferAffiliationType,
  ServiceStatement,
  STATEMENT_STATUS_LABELS,
  STATEMENT_STATUS_ORDER,
  StatementMessageAction,
  StatementStatus,
} from '../types/onboarding';
import BulkUploadStatementsModal from './BulkUploadStatementsModal';

interface FinanceStatementsTabProps {
  adminToken: string;
  applications: DriverApplication[];
  fleets: FleetApplication[];
  onSessionExpired: () => void;
  onFeedbackCountChange?: (count: number) => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

type FilterStatus = 'all' | StatementStatus;
type TargetFilter = 'all' | 'driver' | 'fleet';

const ACTION_LABELS: Record<StatementMessageAction, string> = {
  uploaded: '上傳單據',
  feedback: '對方反饋',
  replied: '財務回覆',
  pdf_updated: '更新 PDF',
  confirmed: '確認單據',
  invoice_uploaded: '上傳發票',
  paid: '已過帳',
};

function getStatusColor(status: StatementStatus): string {
  if (status === 'paid') return 'text-[#15803D]';
  if (status === 'feedback_submitted') return 'text-[#EA580C]';
  if (status === 'confirmed_pending_payout' || status === 'confirmed_pending_invoice') {
    return 'text-[#0F2D59]';
  }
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

export default function FinanceStatementsTab({
  adminToken,
  applications,
  fleets,
  onSessionExpired,
  onFeedbackCountChange,
  onNotify,
}: FinanceStatementsTabProps) {
  const [statements, setStatements] = useState<ServiceStatement[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [targetFilter, setTargetFilter] = useState<TargetFilter>('all');
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Bulk upload modal state
  const [createOpen, setCreateOpen] = useState(false);

  // Reply / update PDF state
  const [replyText, setReplyText] = useState('');
  const [replyAmount, setReplyAmount] = useState('');
  const [replyFile, setReplyFile] = useState<File | null>(null);
  const [replying, setReplying] = useState(false);
  const replyFileRef = useRef<HTMLInputElement | null>(null);

  // Payment proof upload state
  const [proofDate, setProofDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [proofRemark, setProofRemark] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [uploadingProof, setUploadingProof] = useState(false);
  const proofFileRef = useRef<HTMLInputElement | null>(null);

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

  const fetchStatements = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/statements', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const parsed = await readSafeJson<{ statements?: ServiceStatement[] }>(res);
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      if (!parsed.ok) {
        onNotify(parsed.error || '讀取服務費單失敗。', 'error');
        return;
      }
      const list = parsed.data?.statements ?? [];
      setStatements(list);
      onFeedbackCountChange?.(list.filter((s) => s.status === 'feedback_submitted').length);
      setSelectedId((prev) => (prev && list.some((s) => s.id === prev) ? prev : list[0]?.id ?? null));
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setLoading(false);
    }
  }, [adminToken, onFeedbackCountChange, onNotify, onSessionExpired]);

  useEffect(() => {
    void fetchStatements();
  }, [fetchStatements]);

  const selected = useMemo(
    () => statements.find((s) => s.id === selectedId) ?? null,
    [statements, selectedId]
  );

  useEffect(() => {
    if (selected) {
      setReplyText('');
      setReplyAmount(selected.amount);
      setReplyFile(null);
      setProofFile(null);
      setProofRemark(selected.paymentRemark || '');
      setProofDate(selected.paymentDate || new Date().toISOString().slice(0, 10));
      setConfirmDeleteId(null);
    }
  }, [selected?.id, selected?.updatedAt]);

  const scopedStatements = useMemo(() => {
    if (targetFilter === 'all') return statements;
    return statements.filter((s) =>
      targetFilter === 'fleet' ? s.targetType === 'fleet' : s.targetType !== 'fleet'
    );
  }, [statements, targetFilter]);

  const counts = useMemo(() => {
    return {
      all: scopedStatements.length,
      pending_confirmation: scopedStatements.filter((s) => s.status === 'pending_confirmation').length,
      feedback_submitted: scopedStatements.filter((s) => s.status === 'feedback_submitted').length,
      awaiting_invoice: scopedStatements.filter((s) => s.status === 'confirmed_pending_invoice').length,
      ready_for_payout: scopedStatements.filter(
        (s) =>
          s.status === 'confirmed_pending_payout' ||
          s.status === 'invoice_uploaded_pending_payout'
      ).length,
      paid: scopedStatements.filter((s) => s.status === 'paid').length,
      driverTotal: statements.filter((s) => s.targetType !== 'fleet').length,
      fleetTotal: statements.filter((s) => s.targetType === 'fleet').length,
    };
  }, [scopedStatements, statements]);

  const availableStatuses = useMemo(() => {
    if (targetFilter === 'driver') return DRIVER_STATEMENT_STATUS_ORDER;
    if (targetFilter === 'fleet') return FLEET_STATEMENT_STATUS_ORDER;
    return STATEMENT_STATUS_ORDER;
  }, [targetFilter]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedStatements.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.id.toLowerCase().includes(q) ||
        s.driverName.toLowerCase().includes(q) ||
        s.licensePlate.toLowerCase().includes(q) ||
        s.periodTitle.toLowerCase().includes(q) ||
        s.applicationId.toLowerCase().includes(q) ||
        (s.fleetId || '').toLowerCase().includes(q) ||
        (s.fleetCompanyName || '').toLowerCase().includes(q) ||
        (s.fleetShortName || '').toLowerCase().includes(q)
      );
    });
  }, [scopedStatements, searchQuery, statusFilter]);

  const updateStatementInList = (next: ServiceStatement) => {
    setStatements((prev) => {
      const exists = prev.some((s) => s.id === next.id);
      const updated = exists ? prev.map((s) => (s.id === next.id ? next : s)) : [next, ...prev];
      updated.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      onFeedbackCountChange?.(updated.filter((s) => s.status === 'feedback_submitted').length);
      return updated;
    });
  };

  const handleOpenCreate = () => {
    const eligibleDrivers = applications.filter((a) => inferAffiliationType(a) !== 'fleet');
    if (eligibleDrivers.length === 0 && fleets.length === 0) {
      onNotify('目前尚未有任何個人司機案件或車隊，請先新增登記。', 'info');
      return;
    }
    setCreateOpen(true);
  };

  const handlePickPdf = (
    e: ChangeEvent<HTMLInputElement>,
    setter: (f: File | null) => void,
    inputRef: React.RefObject<HTMLInputElement | null>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      onNotify('服務費單僅支援 PDF 格式。', 'error');
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      onNotify('PDF 檔案大小不可超過 10 MB。', 'error');
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    setter(file);
  };

  const handlePickProof = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const validMime = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type);
    const validExt = /\.(pdf|jpe?g|png|webp)$/i.test(file.name);
    if (!validMime && !validExt) {
      onNotify('過帳憑證僅支援 JPG、PNG、WebP 或 PDF 格式。', 'error');
      if (proofFileRef.current) proofFileRef.current.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onNotify('過帳憑證檔案大小不可超過 5 MB。', 'error');
      if (proofFileRef.current) proofFileRef.current.value = '';
      return;
    }
    setProofFile(file);
  };

  const handleBulkStatementCreated = useCallback((created: ServiceStatement) => {
    setStatements((prev) => {
      const exists = prev.some((s) => s.id === created.id);
      const updated = exists ? prev.map((s) => (s.id === created.id ? created : s)) : [created, ...prev];
      updated.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      onFeedbackCountChange?.(updated.filter((s) => s.status === 'feedback_submitted').length);
      return updated;
    });
    setSelectedId(created.id);
  }, [onFeedbackCountChange]);

  const handleReplyAndUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    if (!replyText.trim() && !replyFile) {
      onNotify('請輸入回覆內容或選擇新版 PDF。', 'info');
      return;
    }
    setReplying(true);
    try {
      const fileDataUrl = replyFile ? await readFileAsDataUrl(replyFile) : undefined;
      const res = await fetch(`/api/admin/statements/${encodeURIComponent(selected.id)}/reply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          replyText: replyText.trim(),
          amount: replyAmount.trim(),
          fileName: replyFile?.name,
          fileDataUrl,
        }),
      });
      const parsed = await readSafeJson<{ statement?: ServiceStatement }>(res);
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      if (!parsed.ok || !parsed.data?.statement) {
        onNotify(parsed.error || '送出回覆失敗。', 'error');
        return;
      }
      updateStatementInList(parsed.data.statement);
      setReplyText('');
      setReplyFile(null);
      if (replyFileRef.current) replyFileRef.current.value = '';
      onNotify(
        replyFile ? '已更新新版 PDF 並回覆對方。' : '已回覆反饋，等待對方再次確認。',
        'success'
      );
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setReplying(false);
    }
  };

  const handleUploadProof = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected || !proofFile) {
      onNotify('請選擇過帳憑證檔案（JPG / PNG / WebP / PDF）。', 'info');
      return;
    }
    setUploadingProof(true);
    try {
      const fileDataUrl = await readFileAsDataUrl(proofFile);
      const res = await fetch(
        `/api/admin/statements/${encodeURIComponent(selected.id)}/payment-proof`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({
            fileName: proofFile.name,
            fileDataUrl,
            paymentDate: proofDate,
            paymentRemark: proofRemark.trim(),
          }),
        }
      );
      const parsed = await readSafeJson<{ statement?: ServiceStatement }>(res);
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      if (!parsed.ok || !parsed.data?.statement) {
        onNotify(parsed.error || '上傳過帳憑證失敗。', 'error');
        return;
      }
      updateStatementInList(parsed.data.statement);
      setProofFile(null);
      if (proofFileRef.current) proofFileRef.current.value = '';
      onNotify(
        selected.targetType === 'fleet'
          ? '已上傳過帳憑證，車隊端已可查看下載。'
          : '已上傳過帳憑證，司機端已可查看下載。',
        'success'
      );
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setUploadingProof(false);
    }
  };

  const handleDeleteStatement = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/statements/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      if (!res.ok) {
        const parsed = await readSafeJson<{ error?: string }>(res);
        onNotify(parsed.error || '刪除服務費單失敗。', 'error');
        return;
      }
      setStatements((prev) => {
        const next = prev.filter((s) => s.id !== id);
        onFeedbackCountChange?.(next.filter((s) => s.status === 'feedback_submitted').length);
        if (selectedId === id) setSelectedId(next[0]?.id ?? null);
        return next;
      });
      setConfirmDeleteId(null);
      onNotify('已刪除服務費單。', 'info');
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    }
  };

  const openOrDownloadDoc = async (
    endpoint: string,
    fileName: string,
    title: string,
    mode: 'preview' | 'download'
  ) => {
    try {
      const res = await fetch(endpoint, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      if (!res.ok) {
        const err = await readSafeJson<{ error?: string }>(res);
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

  return (
    <div className="space-y-5">
      {/* Target Type Segmented Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-slate-100 p-1 w-fit">
          {(
            [
              { id: 'all', label: `全部 (${statements.length})` },
              { id: 'driver', label: `個人司機 (${counts.driverTotal})` },
              { id: 'fleet', label: `車隊 (${counts.fleetTotal})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTargetFilter(item.id);
                setStatusFilter('all');
              }}
              className={`h-9 rounded-lg px-4 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                targetFilter === item.id
                  ? 'bg-white text-[#0F2D59] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500">
          車隊單據確認後須由車隊上傳發票，財務核對後才可過帳。
        </p>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: '全部單據', value: counts.all, color: 'text-slate-900' },
          { label: '待確認', value: counts.pending_confirmation, color: 'text-[#0057C2]' },
          { label: '有反饋待回覆', value: counts.feedback_submitted, color: 'text-[#EA580C]' },
          { label: '待車隊傳發票', value: counts.awaiting_invoice, color: 'text-[#0F2D59]' },
          { label: '待過帳', value: counts.ready_for_payout, color: 'text-[#0F2D59]' },
          { label: '已過帳', value: counts.paid, color: 'text-[#15803D]' },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-xs text-slate-500">{item.label}</p>
            <p className={`mt-1 font-mono text-2xl font-bold tabular-nums ${item.color}`}>
              {item.value}
            </p>
          </div>
        ))}
      </div>

      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="搜尋單號、司機／車隊名稱、車牌或期數"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as FilterStatus)}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-[#0057C2]"
          >
            <option value="all">全部狀態</option>
            {availableStatuses.map((st) => (
              <option key={st} value={st}>
                {STATEMENT_STATUS_LABELS[st]}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchStatements()}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            重新整理
          </button>
          <button
            type="button"
            onClick={handleOpenCreate}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0057C2] px-4 text-xs font-semibold text-white hover:bg-[#00449E] cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            批量上傳服務費單
          </button>
        </div>
      </div>

      {/* Main Content Split */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
          <FileText className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-base font-semibold text-slate-900">
            {statements.length === 0 ? '尚未上傳任何服務費單' : '找不到符合條件的單據'}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            點擊上方「批量上傳服務費單」可同時填入多筆紀錄並拖放多份 PDF。
          </p>
        </div>
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_440px]">
          {/* Table */}
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-[#F8FAFC] text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-4 py-3 whitespace-nowrap">單號 / 期數</th>
                  <th className="px-4 py-3 whitespace-nowrap">對象（司機／車隊）</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">金額</th>
                  <th className="px-4 py-3 whitespace-nowrap">版本</th>
                  <th className="px-4 py-3 whitespace-nowrap">狀態</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">更新時間</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((stmt) => {
                  const active = stmt.id === selectedId;
                  const isFleet = stmt.targetType === 'fleet';
                  return (
                    <tr
                      key={stmt.id}
                      onClick={() => setSelectedId(stmt.id)}
                      className={`cursor-pointer transition-colors ${
                        active ? 'bg-[#EFF6FF]' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs text-slate-500 tabular-nums">
                          {stmt.id} · {isFleet ? '車隊' : '司機'}
                        </p>
                        <p className="font-semibold text-[#0F2D59]">{stmt.periodTitle}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">
                          {isFleet ? stmt.fleetShortName || stmt.fleetCompanyName || stmt.driverName : stmt.driverName}
                        </p>
                        <p className="font-mono text-xs text-slate-500 tabular-nums">
                          {isFleet
                            ? stmt.fleetId || stmt.applicationId
                            : stmt.licensePlate || stmt.applicationId}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap">
                        {stmt.amount ? `HK$ ${stmt.amount}` : '—'}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        v{stmt.currentVersion}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`text-xs font-semibold ${getStatusColor(stmt.status)}`}>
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

          {/* Detail Panel */}
          {selected && (
            <aside className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-4">
                <div className="min-w-0">
                  <p className="font-mono text-xs text-slate-500 tabular-nums">
                    {selected.id} · {selected.targetType === 'fleet' ? '車隊單據' : '司機單據'} · v{selected.currentVersion}
                  </p>
                  <h3 className="mt-1 text-lg font-bold text-[#0F2D59]">{selected.periodTitle}</h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {selected.targetType === 'fleet'
                      ? `${selected.fleetCompanyName || selected.fleetShortName || selected.driverName}（${selected.fleetId || selected.applicationId}）`
                      : `${selected.driverName}（${selected.licensePlate || selected.applicationId}）`}
                    {selected.amount ? ` · HK$ ${selected.amount}` : ''}
                  </p>
                </div>
                <span className={`text-xs font-bold shrink-0 ${getStatusColor(selected.status)}`}>
                  {STATEMENT_STATUS_LABELS[selected.status]}
                </span>
              </div>

              {/* PDF Preview / Download */}
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-500">目前服務費單 PDF</p>
                    <p className="truncate text-xs font-semibold text-slate-900">
                      {selected.currentFile.originalName} ({formatBytes(selected.currentFile.sizeBytes)})
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void openOrDownloadDoc(
                        `/api/admin/statements/${encodeURIComponent(selected.id)}/pdf`,
                        selected.currentFile.originalName,
                        `${selected.periodTitle}（v${selected.currentVersion}）`,
                        'preview'
                      )
                    }
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    預覽
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void openOrDownloadDoc(
                        `/api/admin/statements/${encodeURIComponent(selected.id)}/pdf?download=1`,
                        selected.currentFile.originalName,
                        `${selected.periodTitle}（v${selected.currentVersion}）`,
                        'download'
                      )
                    }
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    下載
                  </button>
                </div>
              </div>

              {/* Fleet Invoice Section (only for fleet statements) */}
              {selected.targetType === 'fleet' && (
                <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#0F2D59]">車隊發票</p>
                      {selected.invoice ? (
                        <p className="mt-0.5 truncate text-xs font-semibold text-slate-900">
                          {selected.invoice.originalName} ({formatBytes(selected.invoice.sizeBytes)})
                        </p>
                      ) : (
                        <p className="mt-0.5 text-xs text-slate-600">
                          {selected.status === 'confirmed_pending_invoice'
                            ? '車隊已確認單據，等待車隊上傳發票後即可過帳。'
                            : '車隊尚未上傳發票（確認單據後開放上傳）。'}
                        </p>
                      )}
                      {selected.invoiceRemark && (
                        <p className="mt-0.5 text-xs text-[#0F2D59]">
                          備註：{selected.invoiceRemark}
                        </p>
                      )}
                    </div>
                  </div>
                  {selected.invoice && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void openOrDownloadDoc(
                            `/api/admin/statements/${encodeURIComponent(selected.id)}/invoice`,
                            selected.invoice!.originalName,
                            `${selected.periodTitle}｜車隊發票`,
                            'preview'
                          )
                        }
                        className="inline-flex h-9 items-center gap-1 rounded-lg border border-blue-200 bg-white px-3 text-xs font-semibold text-[#0F2D59] hover:bg-blue-50 cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        預覽發票
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void openOrDownloadDoc(
                            `/api/admin/statements/${encodeURIComponent(selected.id)}/invoice?download=1`,
                            selected.invoice!.originalName,
                            `${selected.periodTitle}｜車隊發票`,
                            'download'
                          )
                        }
                        className="inline-flex h-9 items-center gap-1 rounded-lg bg-[#0057C2] px-3 text-xs font-semibold text-white hover:bg-[#00449E] cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        下載發票
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Reply & Optional PDF Update (available before paid) */}
              {selected.status !== 'paid' && (
                <form
                  onSubmit={handleReplyAndUpdate}
                  className="space-y-3 border-t border-slate-100 pt-4"
                >
                  <p className="text-xs font-bold text-[#0F2D59]">
                    回覆意見 ／ 視需要更新 PDF
                  </p>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <input
                      type="text"
                      placeholder="金額（選填更新）"
                      value={replyAmount}
                      onChange={(e) => setReplyAmount(e.target.value)}
                      className="h-9 rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#0057C2] tabular-nums"
                    />
                    <label className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-[#F8FAFC] px-3 text-xs font-medium text-slate-700 hover:border-[#0057C2]">
                      <Upload className="h-3.5 w-3.5 text-[#0057C2]" />
                      <span className="truncate">
                        {replyFile ? replyFile.name : '選擇新版 PDF（可選）'}
                      </span>
                      <input
                        ref={replyFileRef}
                        type="file"
                        accept="application/pdf,.pdf"
                        onChange={(e) => handlePickPdf(e, setReplyFile, replyFileRef)}
                        className="sr-only"
                      />
                    </label>
                  </div>
                  <textarea
                    rows={3}
                    placeholder="輸入回覆說明（送出後狀態會改回「待確認」）。"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
                  />
                  <button
                    type="submit"
                    disabled={replying || (!replyText.trim() && !replyFile)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0057C2] px-4 text-xs font-semibold text-white hover:bg-[#00449E] disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {replying ? '送出中…' : replyFile ? '更新 PDF 並回覆' : '送出回覆'}
                  </button>
                </form>
              )}

              {/* Payment Proof Upload (driver: confirmed_pending_payout; fleet: invoice_uploaded_pending_payout; both: paid replace) */}
              {((selected.targetType === 'fleet' &&
                selected.status === 'invoice_uploaded_pending_payout') ||
                (selected.targetType !== 'fleet' &&
                  selected.status === 'confirmed_pending_payout') ||
                selected.status === 'paid') && (
                <form
                  onSubmit={handleUploadProof}
                  className="space-y-3 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-[#166534]">
                      <CheckCircle2 className="h-4 w-4" />
                      {selected.status === 'paid' ? '已上傳過帳憑證（可替換）' : '上傳過帳憑證（JPG / PDF）'}
                    </p>
                    {selected.paymentProof && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void openOrDownloadDoc(
                              `/api/admin/statements/${encodeURIComponent(selected.id)}/payment-proof`,
                              selected.paymentProof!.originalName,
                              `${selected.periodTitle}｜過帳憑證`,
                              'preview'
                            )
                          }
                          className="text-xs font-semibold text-[#166534] hover:underline cursor-pointer"
                        >
                          檢視
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void openOrDownloadDoc(
                              `/api/admin/statements/${encodeURIComponent(
                                selected.id
                              )}/payment-proof?download=1`,
                              selected.paymentProof!.originalName,
                              `${selected.periodTitle}｜過帳憑證`,
                              'download'
                            )
                          }
                          className="text-xs font-semibold text-[#166534] hover:underline cursor-pointer"
                        >
                          下載
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <input
                      type="date"
                      value={proofDate}
                      onChange={(e) => setProofDate(e.target.value)}
                      className="h-9 rounded-lg border border-emerald-200 bg-white px-2.5 font-mono text-xs text-slate-900"
                    />
                    <label className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-emerald-400 bg-white px-2.5 text-xs font-medium text-[#166534] hover:bg-emerald-50">
                      <Upload className="h-3.5 w-3.5" />
                      <span className="truncate">
                        {proofFile ? proofFile.name : '選擇憑證檔案'}
                      </span>
                      <input
                        ref={proofFileRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf"
                        onChange={handlePickProof}
                        className="sr-only"
                      />
                    </label>
                  </div>
                  <input
                    type="text"
                    placeholder="過帳備註（選填，例如銀行參考編號）"
                    value={proofRemark}
                    onChange={(e) => setProofRemark(e.target.value)}
                    className="h-9 w-full rounded-lg border border-emerald-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400"
                  />
                  <button
                    type="submit"
                    disabled={uploadingProof || !proofFile}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#15803D] px-4 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {uploadingProof
                      ? '上傳中…'
                      : selected.status === 'paid'
                        ? '更新過帳憑證'
                        : '確認已過帳並上傳'}
                  </button>
                </form>
              )}

              {/* Timeline */}
              <div className="border-t border-slate-100 pt-4">
                <p className="text-xs font-semibold text-slate-500">往來紀錄</p>
                <ol className="mt-2.5 max-h-60 space-y-2 overflow-y-auto pr-1">
                  {selected.messages.map((msg) => {
                    const isExternal = msg.role === 'driver' || msg.role === 'fleet';
                    const roleLabel =
                      msg.role === 'fleet' ? '車隊' : msg.role === 'driver' ? '司機' : '財務';
                    return (
                      <li
                        key={msg.id}
                        className={`rounded-lg border p-2.5 text-xs ${
                          isExternal
                            ? 'border-[#FED7AA] bg-[#FFF7ED]'
                            : 'border-slate-200 bg-[#F8FAFC]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`font-semibold ${
                              isExternal ? 'text-[#9A3412]' : 'text-[#0F2D59]'
                            }`}
                          >
                            {roleLabel} · {ACTION_LABELS[msg.action]}
                            {msg.version ? `（v${msg.version}）` : ''}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            {formatDateTime(msg.createdAt).slice(5)}
                          </span>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-slate-800">{msg.text}</p>
                      </li>
                    );
                  })}
                </ol>
              </div>

              {/* Delete (two-step inline confirmation) */}
              <div className="flex items-center justify-end border-t border-slate-100 pt-3">
                {confirmDeleteId === selected.id ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#C2410C]">確定刪除此單據？</span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteStatement(selected.id)}
                      className="rounded-lg bg-[#C2410C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#9A3412] cursor-pointer"
                    >
                      確定刪除
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(selected.id)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-[#C2410C] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    刪除單據
                  </button>
                )}
              </div>
            </aside>
          )}
        </div>
      )}

      {/* Bulk Upload Statements Modal */}
      {createOpen && (
        <BulkUploadStatementsModal
          adminToken={adminToken}
          applications={applications}
          fleets={fleets}
          onClose={() => setCreateOpen(false)}
          onStatementCreated={handleBulkStatementCreated}
          onSessionExpired={onSessionExpired}
          onNotify={onNotify}
        />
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
    </div>
  );
}
