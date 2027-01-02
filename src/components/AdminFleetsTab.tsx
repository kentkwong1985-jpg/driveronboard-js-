import {
  Building2,
  ClipboardCopy,
  Download,
  Eye,
  FileText,
  KeyRound,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildFleetPortalLoginMessage,
  copyToClipboard,
  formatBytes,
  formatDateTime,
} from '../lib/storage';
import {
  FLEET_PAYMENT_METHOD_LABELS,
  FLEET_STATUS_LABELS,
  FLEET_STATUS_ORDER,
  FleetAccountSummary,
  FleetApplication,
  FleetPaymentMethod,
  FleetStatus,
} from '../types/onboarding';

interface AdminFleetsTabProps {
  adminToken: string;
  fleets: FleetApplication[];
  onFleetsChange: (fleets: FleetApplication[]) => void;
  onSessionExpired: () => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

type StatusFilter = 'all' | FleetStatus;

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

function getStatusColor(status: FleetStatus): string {
  if (status === 'approved') return 'text-[#15803D]';
  if (status === 'needs_info') return 'text-[#EA580C]';
  if (status === 'suspended') return 'text-slate-500';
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

const MAX_BR_BYTES = 10 * 1024 * 1024;
const MAX_BANK_PROOF_BYTES = 5 * 1024 * 1024;
const DOC_MIME_SET = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const DOC_EXT_REGEX = /\.(pdf|jpe?g|png|webp)$/i;

export default function AdminFleetsTab({
  adminToken,
  fleets,
  onFleetsChange,
  onSessionExpired,
  onNotify,
}: AdminFleetsTabProps) {
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(() => fleets[0]?.id ?? null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Fleet profile & approval draft
  const [draftCompanyName, setDraftCompanyName] = useState('');
  const [draftShortName, setDraftShortName] = useState('');
  const [draftContactName, setDraftContactName] = useState('');
  const [draftPhone, setDraftPhone] = useState('');
  const [draftPaymentMethod, setDraftPaymentMethod] = useState<'' | FleetPaymentMethod>('');
  const [draftBankName, setDraftBankName] = useState('');
  const [draftBankAccountName, setDraftBankAccountName] = useState('');
  const [draftBankAccountNumber, setDraftBankAccountNumber] = useState('');
  const [draftStatus, setDraftStatus] = useState<FleetStatus>('pending_review');
  const [draftNote, setDraftNote] = useState('');
  const [savingFleet, setSavingFleet] = useState(false);

  // Attachment management
  const [uploadingDocKind, setUploadingDocKind] = useState<'br' | 'bank-proof' | null>(null);
  const [confirmRemoveDoc, setConfirmRemoveDoc] = useState<'br' | 'bank-proof' | null>(null);
  const brInputRef = useRef<HTMLInputElement | null>(null);
  const bankProofInputRef = useRef<HTMLInputElement | null>(null);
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

  // Fleet login account draft
  const [loginName, setLoginName] = useState('');
  const [password, setPassword] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [savingAccount, setSavingAccount] = useState(false);
  const [lastIssued, setLastIssued] = useState<{ loginName: string; password: string } | null>(null);

  const fetchFleets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/fleets', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      const parsed = await readSafeJson<{ fleets?: FleetApplication[] }>(res);
      if (!parsed.ok) {
        onNotify(parsed.error || '讀取車隊清單失敗。', 'error');
        return;
      }
      const list = parsed.data?.fleets ?? [];
      onFleetsChange(list);
      setSelectedId((prev) => (prev && list.some((f) => f.id === prev) ? prev : list[0]?.id ?? null));
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setLoading(false);
    }
  }, [adminToken, onFleetsChange, onNotify, onSessionExpired]);

  useEffect(() => {
    void fetchFleets();
  }, [fetchFleets]);

  const selected = useMemo(
    () => fleets.find((f) => f.id === selectedId) ?? null,
    [fleets, selectedId]
  );

  useEffect(() => {
    if (selected) {
      setDraftCompanyName(selected.companyName);
      setDraftShortName(selected.shortName);
      setDraftContactName(selected.contactName);
      setDraftPhone(selected.phone);
      setDraftPaymentMethod(selected.paymentMethod ?? '');
      setDraftBankName(selected.bankName ?? '');
      setDraftBankAccountName(selected.bankAccountName ?? '');
      setDraftBankAccountNumber(selected.bankAccountNumber ?? '');
      setDraftStatus(selected.status);
      setDraftNote(selected.specialistNote);
      setLoginName(selected.fleetAccount?.loginName ?? '');
      setPassword('');
      setEnabled(selected.fleetAccount?.enabled ?? true);
      setLastIssued(null);
      setConfirmDeleteId(null);
      setConfirmRemoveDoc(null);
    }
  }, [selected?.id, selected?.updatedAt, selected?.fleetAccount?.loginName, selected?.fleetAccount?.enabled]);

  const counts = useMemo(() => {
    return {
      total: fleets.length,
      pending_review: fleets.filter((f) => f.status === 'pending_review').length,
      needs_info: fleets.filter((f) => f.status === 'needs_info').length,
      approved: fleets.filter((f) => f.status === 'approved').length,
      withAccount: fleets.filter((f) => Boolean(f.fleetAccount?.enabled)).length,
    };
  }, [fleets]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return fleets.filter((f) => {
      if (statusFilter !== 'all' && f.status !== statusFilter) return false;
      if (!q) return true;
      return (
        f.id.toLowerCase().includes(q) ||
        f.companyName.toLowerCase().includes(q) ||
        f.shortName.toLowerCase().includes(q) ||
        f.contactName.toLowerCase().includes(q) ||
        f.phone.toLowerCase().includes(q)
      );
    });
  }, [fleets, searchQuery, statusFilter]);

  const handleSaveFleet = async () => {
    if (!selected) return;
    if (!draftCompanyName.trim() || !draftShortName.trim() || !draftContactName.trim() || !draftPhone.trim()) {
      onNotify('公司名稱、簡稱、聯絡人與電話皆不可為空。', 'info');
      return;
    }
    if (draftPaymentMethod === 'bank_transfer') {
      if (!draftBankName.trim() || !draftBankAccountName.trim() || !draftBankAccountNumber.trim()) {
        onNotify('選擇銀行過帳時，請完整填寫銀行名稱、戶口名稱與戶口號碼。', 'info');
        return;
      }
    }
    setSavingFleet(true);
    try {
      const res = await fetch(`/api/admin/fleets/${encodeURIComponent(selected.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          companyName: draftCompanyName.trim(),
          shortName: draftShortName.trim(),
          contactName: draftContactName.trim(),
          phone: draftPhone.trim(),
          paymentMethod: draftPaymentMethod,
          bankName: draftBankName.trim(),
          bankAccountName: draftBankAccountName.trim(),
          bankAccountNumber: draftBankAccountNumber.trim(),
          status: draftStatus,
          specialistNote: draftNote.trim(),
        }),
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      const parsed = await readSafeJson<{ fleet?: FleetApplication }>(res);
      if (!parsed.ok || !parsed.data?.fleet) {
        onNotify(parsed.error || '儲存車隊資料失敗。', 'error');
        return;
      }
      const updated = parsed.data.fleet;
      onFleetsChange(fleets.map((f) => (f.id === updated.id ? updated : f)));
      onNotify(`已儲存車隊「${updated.shortName}」審批與資料。`, 'success');
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setSavingFleet(false);
    }
  };

  const openOrDownloadFleetDoc = async (
    kind: 'br' | 'bank-proof',
    fileName: string,
    title: string,
    mode: 'preview' | 'download'
  ) => {
    if (!selected) return;
    const qs = mode === 'download' ? '?download=1' : '';
    try {
      const res = await fetch(`/api/admin/fleets/${encodeURIComponent(selected.id)}/${kind}${qs}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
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

  const handleUploadFleetDoc = async (kind: 'br' | 'bank-proof', e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selected) return;
    const label = kind === 'br' ? 'BR（商業登記證）' : '銀行證明相片';
    const maxBytes = kind === 'br' ? MAX_BR_BYTES : MAX_BANK_PROOF_BYTES;
    if (!DOC_MIME_SET.has(file.type) && !DOC_EXT_REGEX.test(file.name)) {
      onNotify(`${label}僅支援 PDF、JPG、PNG 或 WebP 格式。`, 'error');
      return;
    }
    if (file.size > maxBytes) {
      onNotify(`${label}檔案大小不可超過 ${Math.round(maxBytes / (1024 * 1024))} MB。`, 'error');
      return;
    }

    setUploadingDocKind(kind);
    try {
      const fileDataUrl = await readFileAsDataUrl(file);
      const res = await fetch(`/api/admin/fleets/${encodeURIComponent(selected.id)}/${kind}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ fileName: file.name, fileDataUrl }),
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      const parsed = await readSafeJson<{ fleet?: FleetApplication }>(res);
      if (!parsed.ok || !parsed.data?.fleet) {
        onNotify(parsed.error || `上傳${label}失敗。`, 'error');
        return;
      }
      const updated = parsed.data.fleet;
      onFleetsChange(fleets.map((f) => (f.id === updated.id ? updated : f)));
      onNotify(`已更新${label}。`, 'success');
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setUploadingDocKind(null);
    }
  };

  const handleRemoveFleetDoc = async (kind: 'br' | 'bank-proof') => {
    if (!selected) return;
    const label = kind === 'br' ? 'BR（商業登記證）' : '銀行證明相片';
    try {
      const res = await fetch(`/api/admin/fleets/${encodeURIComponent(selected.id)}/${kind}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      const parsed = await readSafeJson<{ fleet?: FleetApplication }>(res);
      if (!parsed.ok || !parsed.data?.fleet) {
        onNotify(parsed.error || `移除${label}失敗。`, 'error');
        return;
      }
      const updated = parsed.data.fleet;
      onFleetsChange(fleets.map((f) => (f.id === updated.id ? updated : f)));
      setConfirmRemoveDoc(null);
      onNotify(`已移除${label}。`, 'info');
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    }
  };

  const handleSaveAccount = async () => {
    if (!selected) return;
    const cleanLogin = loginName.trim();
    const cleanPass = password.trim();
    const existing = selected.fleetAccount ?? null;

    if (!cleanLogin) {
      onNotify('請輸入車隊登入帳號。', 'info');
      return;
    }
    if (!existing && cleanPass.length < 6) {
      onNotify('首次建立帳戶時，密碼至少需要 6 個字元。', 'info');
      return;
    }
    if (existing && cleanPass.length > 0 && cleanPass.length < 6) {
      onNotify('重設密碼至少需要 6 個字元。', 'info');
      return;
    }

    setSavingAccount(true);
    try {
      const res = await fetch(`/api/admin/fleets/${encodeURIComponent(selected.id)}/account`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          loginName: cleanLogin,
          password: cleanPass || undefined,
          enabled,
        }),
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      const parsed = await readSafeJson<{ fleetAccount?: FleetAccountSummary }>(res);
      if (!parsed.ok || !parsed.data?.fleetAccount) {
        onNotify(parsed.error || '儲存車隊登入帳號失敗。', 'error');
        return;
      }
      const updatedAccount = parsed.data.fleetAccount;
      onFleetsChange(
        fleets.map((f) => (f.id === selected.id ? { ...f, fleetAccount: updatedAccount } : f))
      );
      if (cleanPass) {
        setLastIssued({ loginName: updatedAccount.loginName, password: cleanPass });
      }
      setPassword('');
      onNotify(
        existing ? '已更新車隊網站登入帳號。' : '已開通車隊網站登入帳號，可複製通知傳送給窗口。',
        'success'
      );
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setSavingAccount(false);
    }
  };

  const handleCopyLoginNotice = async () => {
    if (!selected || !lastIssued) return;
    const msg = buildFleetPortalLoginMessage(selected, lastIssued.loginName, lastIssued.password);
    const ok = await copyToClipboard(msg);
    onNotify(ok ? '已複製車隊登入通知文字。' : '複製失敗，請手動選取。', ok ? 'success' : 'error');
  };

  const handleDeleteFleet = async (fleetId: string) => {
    try {
      const res = await fetch(`/api/admin/fleets/${encodeURIComponent(fleetId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      if (!res.ok) {
        const parsed = await readSafeJson(res);
        onNotify(parsed.error || '刪除車隊失敗。', 'error');
        return;
      }
      const next = fleets.filter((f) => f.id !== fleetId);
      onFleetsChange(next);
      setSelectedId(next[0]?.id ?? null);
      setConfirmDeleteId(null);
      onNotify('已刪除車隊及相關帳號與服務費單。', 'success');
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { label: '全部車隊', value: counts.total, color: 'text-slate-900' },
          { label: '待專員審核', value: counts.pending_review, color: 'text-[#0057C2]' },
          { label: '需補件／核對', value: counts.needs_info, color: 'text-[#EA580C]' },
          { label: '已核准', value: counts.approved, color: 'text-[#15803D]' },
          { label: '已開通登入', value: counts.withAccount, color: 'text-[#0F2D59]' },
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
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="搜尋車隊編號、公司名、簡稱、聯絡人或電話"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-[#0057C2]"
          >
            <option value="all">全部狀態</option>
            {FLEET_STATUS_ORDER.map((st) => (
              <option key={st} value={st}>
                {FLEET_STATUS_LABELS[st]}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void fetchFleets()}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          重新整理
        </button>
      </div>

      {/* List + Drawer */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
          <Building2 className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-base font-semibold text-slate-900">
            {fleets.length === 0 ? '目前尚無車隊入駐申請' : '找不到符合條件的車隊'}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            外部車隊可於首頁「入職／入駐 → 車隊入駐登記」填寫資料並送出申請。
          </p>
        </div>
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-[#F8FAFC] text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-4 py-3">編號 / 公司名</th>
                  <th className="px-4 py-3">簡稱</th>
                  <th className="px-4 py-3">聯絡人 · 電話</th>
                  <th className="px-4 py-3">審批狀態</th>
                  <th className="px-4 py-3 text-right">申請時間</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((fleet) => {
                  const active = fleet.id === selectedId;
                  return (
                    <tr
                      key={fleet.id}
                      onClick={() => setSelectedId(fleet.id)}
                      className={`cursor-pointer transition-colors ${
                        active ? 'bg-[#EFF6FF]' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs text-slate-500 tabular-nums">{fleet.id}</p>
                        <p className="font-semibold text-[#0F2D59]">{fleet.companyName}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {fleet.paymentMethod
                            ? FLEET_PAYMENT_METHOD_LABELS[fleet.paymentMethod]
                            : '支付未指定'}
                          {' · '}
                          {fleet.brDocument ? '已附 BR' : '未附 BR'}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">{fleet.shortName}</td>
                      <td className="px-4 py-3">
                        <p className="text-slate-900">{fleet.contactName}</p>
                        <p className="font-mono text-xs text-slate-500 tabular-nums">{fleet.phone}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`text-xs font-semibold ${getStatusColor(fleet.status)}`}>
                          {FLEET_STATUS_LABELS[fleet.status]}
                        </span>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {fleet.fleetAccount
                            ? fleet.fleetAccount.enabled
                              ? '已開通登入'
                              : '登入已停用'
                            : '未開通登入'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {formatDateTime(fleet.createdAt).slice(5, 16)}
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
                <p className="font-mono text-xs text-slate-500 tabular-nums">{selected.id}</p>
                <h2 className="mt-0.5 text-lg font-bold text-[#0F2D59]">{selected.companyName}</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  簡稱：{selected.shortName} · 更新：{formatDateTime(selected.updatedAt)}
                </p>
              </div>

              {/* Approval & Info Editor */}
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700">公司名稱</label>
                  <input
                    type="text"
                    value={draftCompanyName}
                    onChange={(e) => setDraftCompanyName(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#0057C2]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700">車隊簡稱</label>
                    <input
                      type="text"
                      value={draftShortName}
                      onChange={(e) => setDraftShortName(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#0057C2]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700">審批狀態</label>
                    <select
                      value={draftStatus}
                      onChange={(e) => setDraftStatus(e.target.value as FleetStatus)}
                      className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900 focus:border-[#0057C2]"
                    >
                      {FLEET_STATUS_ORDER.map((st) => (
                        <option key={st} value={st}>
                          {FLEET_STATUS_LABELS[st]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700">聯絡人</label>
                    <input
                      type="text"
                      value={draftContactName}
                      onChange={(e) => setDraftContactName(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#0057C2]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700">電話</label>
                    <input
                      type="text"
                      value={draftPhone}
                      onChange={(e) => setDraftPhone(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-[#0057C2] tabular-nums"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700">支付方式</label>
                  <select
                    value={draftPaymentMethod}
                    onChange={(e) => setDraftPaymentMethod(e.target.value as '' | FleetPaymentMethod)}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900 focus:border-[#0057C2]"
                  >
                    <option value="">未指定</option>
                    <option value="bank_transfer">銀行過帳</option>
                    <option value="cheque">支票</option>
                  </select>
                </div>

                {draftPaymentMethod === 'bank_transfer' && (
                  <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 space-y-2.5">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700">銀行名稱</label>
                        <input
                          type="text"
                          value={draftBankName}
                          onChange={(e) => setDraftBankName(e.target.value)}
                          placeholder="例如：HSBC"
                          className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#0057C2]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700">戶口名稱</label>
                        <input
                          type="text"
                          value={draftBankAccountName}
                          onChange={(e) => setDraftBankAccountName(e.target.value)}
                          placeholder="收款戶口名稱"
                          className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#0057C2]"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">戶口號碼</label>
                      <input
                        type="text"
                        value={draftBankAccountNumber}
                        onChange={(e) => setDraftBankAccountNumber(e.target.value)}
                        placeholder="004-123-456789-838"
                        className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-[#0057C2] tabular-nums"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block font-semibold text-slate-700">專員備註（車隊登入後可見）</label>
                  <textarea
                    rows={2}
                    value={draftNote}
                    onChange={(e) => setDraftNote(e.target.value)}
                    placeholder="填寫審批說明或補件指示…"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
                  />
                </div>
                <button
                  type="button"
                  disabled={savingFleet}
                  onClick={() => void handleSaveFleet()}
                  className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[#0057C2] px-4 text-xs font-semibold text-white hover:bg-[#00449E] disabled:opacity-60 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingFleet ? '儲存中…' : '儲存審批與車隊資料'}
                </button>
              </div>

              {/* BR & Bank Proof Attachments */}
              <div className="space-y-3 border-t border-slate-100 pt-3 text-xs">
                <p className="font-bold text-[#0F2D59]">入駐附件管理</p>

                {/* BR Document */}
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">商業登記證（BR）</span>
                    <span className="text-[11px] text-slate-500">上限 10 MB</span>
                  </div>
                  {selected.brDocument ? (
                    <>
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-[#0057C2]" />
                        <span className="truncate font-medium text-slate-900">
                          {selected.brDocument.originalName}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                          {formatBytes(selected.brDocument.sizeBytes)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void openOrDownloadFleetDoc(
                              'br',
                              selected.brDocument!.originalName,
                              `${selected.shortName} · 商業登記證（BR）`,
                              'preview'
                            )
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          預覽
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void openOrDownloadFleetDoc(
                              'br',
                              selected.brDocument!.originalName,
                              `${selected.shortName} · 商業登記證（BR）`,
                              'download'
                            )
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                          下載
                        </button>
                        <button
                          type="button"
                          disabled={uploadingDocKind === 'br'}
                          onClick={() => brInputRef.current?.click()}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#0057C2] bg-white px-2.5 text-[11px] font-semibold text-[#0057C2] hover:bg-[#EFF6FF] disabled:opacity-50 cursor-pointer"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          {uploadingDocKind === 'br' ? '上傳中…' : '替換'}
                        </button>
                        {confirmRemoveDoc === 'br' ? (
                          <span className="inline-flex items-center gap-1.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() => void handleRemoveFleetDoc('br')}
                              className="font-semibold text-[#C2410C] hover:underline cursor-pointer"
                            >
                              確定移除
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveDoc(null)}
                              className="text-slate-500 hover:text-slate-800 cursor-pointer"
                            >
                              取消
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveDoc('br')}
                            className="ml-auto text-[11px] font-medium text-slate-400 hover:text-[#C2410C] cursor-pointer"
                          >
                            移除
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">尚未上傳 BR 檔案</span>
                      <button
                        type="button"
                        disabled={uploadingDocKind === 'br'}
                        onClick={() => brInputRef.current?.click()}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#0057C2] bg-white px-2.5 text-[11px] font-semibold text-[#0057C2] hover:bg-[#EFF6FF] disabled:opacity-50 cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {uploadingDocKind === 'br' ? '上傳中…' : '補傳 BR'}
                      </button>
                    </div>
                  )}
                  <input
                    ref={brInputRef}
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp"
                    onChange={(e) => void handleUploadFleetDoc('br', e)}
                    className="sr-only"
                  />
                </div>

                {/* Bank Proof Document */}
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">銀行證明相片</span>
                    <span className="text-[11px] text-slate-500">上限 5 MB</span>
                  </div>
                  {selected.bankProofDocument ? (
                    <>
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-[#0057C2]" />
                        <span className="truncate font-medium text-slate-900">
                          {selected.bankProofDocument.originalName}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                          {formatBytes(selected.bankProofDocument.sizeBytes)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void openOrDownloadFleetDoc(
                              'bank-proof',
                              selected.bankProofDocument!.originalName,
                              `${selected.shortName} · 銀行證明相片`,
                              'preview'
                            )
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          預覽
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void openOrDownloadFleetDoc(
                              'bank-proof',
                              selected.bankProofDocument!.originalName,
                              `${selected.shortName} · 銀行證明相片`,
                              'download'
                            )
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                          下載
                        </button>
                        <button
                          type="button"
                          disabled={uploadingDocKind === 'bank-proof'}
                          onClick={() => bankProofInputRef.current?.click()}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#0057C2] bg-white px-2.5 text-[11px] font-semibold text-[#0057C2] hover:bg-[#EFF6FF] disabled:opacity-50 cursor-pointer"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          {uploadingDocKind === 'bank-proof' ? '上傳中…' : '替換'}
                        </button>
                        {confirmRemoveDoc === 'bank-proof' ? (
                          <span className="inline-flex items-center gap-1.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() => void handleRemoveFleetDoc('bank-proof')}
                              className="font-semibold text-[#C2410C] hover:underline cursor-pointer"
                            >
                              確定移除
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveDoc(null)}
                              className="text-slate-500 hover:text-slate-800 cursor-pointer"
                            >
                              取消
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveDoc('bank-proof')}
                            className="ml-auto text-[11px] font-medium text-slate-400 hover:text-[#C2410C] cursor-pointer"
                          >
                            移除
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">尚未上傳銀行證明</span>
                      <button
                        type="button"
                        disabled={uploadingDocKind === 'bank-proof'}
                        onClick={() => bankProofInputRef.current?.click()}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#0057C2] bg-white px-2.5 text-[11px] font-semibold text-[#0057C2] hover:bg-[#EFF6FF] disabled:opacity-50 cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {uploadingDocKind === 'bank-proof' ? '上傳中…' : '補傳證明'}
                      </button>
                    </div>
                  )}
                  <input
                    ref={bankProofInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf"
                    onChange={(e) => void handleUploadFleetDoc('bank-proof', e)}
                    className="sr-only"
                  />
                </div>
              </div>

              {/* Fleet Login Account Card */}
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-bold text-[#0F2D59]">
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>車隊網站登入帳號</span>
                  </div>
                  <span
                    className={`text-[11px] font-semibold ${
                      selected.fleetAccount
                        ? selected.fleetAccount.enabled
                          ? 'text-[#15803D]'
                          : 'text-[#C2410C]'
                        : 'text-slate-500'
                    }`}
                  >
                    {selected.fleetAccount
                      ? selected.fleetAccount.enabled
                        ? '已開通'
                        : '已停用'
                      : '未開通'}
                  </span>
                </div>

                {selected.fleetAccount?.lastLoginAt && (
                  <p className="text-[11px] text-slate-500">
                    最近登入：
                    <span className="font-mono tabular-nums">
                      {formatDateTime(selected.fleetAccount.lastLoginAt)}
                    </span>
                  </p>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">登入帳號</label>
                  <input
                    type="text"
                    value={loginName}
                    onChange={(e) => setLoginName(e.target.value)}
                    placeholder="3–40 位英數字，例如：fleet_xunda"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#0057C2]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    {selected.fleetAccount ? '重設密碼（留空則維持原密碼）' : '初始密碼（至少 6 位）'}
                  </label>
                  <input
                    type="text"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={selected.fleetAccount ? '留空不變更密碼' : '請輸入初始密碼'}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
                  />
                </div>

                <label className="flex items-center gap-2 text-[11px] font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                    className="h-4 w-4 accent-[#0057C2]"
                  />
                  允許車隊登入平台查看服務費單與上傳發票
                </label>

                <button
                  type="button"
                  disabled={savingAccount}
                  onClick={() => void handleSaveAccount()}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-[#0057C2] bg-white px-3 text-xs font-semibold text-[#0057C2] hover:bg-[#EFF6FF] disabled:opacity-60 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingAccount
                    ? '儲存中…'
                    : selected.fleetAccount
                      ? '更新帳號設定'
                      : '開通車隊登入帳號'}
                </button>

                {lastIssued && (
                  <button
                    type="button"
                    onClick={() => void handleCopyLoginNotice()}
                    className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-[#15803D] bg-[#F0FDF4] px-3 text-xs font-semibold text-[#166534] hover:bg-[#DCFCE7] cursor-pointer"
                  >
                    <ClipboardCopy className="h-3.5 w-3.5" />
                    複製 WhatsApp 車隊登入通知
                  </button>
                )}
              </div>

              {/* Delete Fleet */}
              <div className="flex justify-end border-t border-slate-100 pt-2">
                {confirmDeleteId !== selected.id ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(selected.id)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-[#C2410C] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    刪除此車隊
                  </button>
                ) : (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-[#9A3412]">連同帳號與單據刪除？</span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteFleet(selected.id)}
                      className="font-semibold text-[#C2410C] hover:underline cursor-pointer"
                    >
                      確認刪除
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      取消
                    </button>
                  </div>
                )}
              </div>
            </aside>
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
    </div>
  );
}
