import { ClipboardCopy, KeyRound, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { buildDriverPortalLoginMessage, copyToClipboard, formatDateTime } from '../lib/storage';
import { DriverAccountSummary, DriverApplication } from '../types/onboarding';

interface DriverAccountCardProps {
  application: DriverApplication;
  adminToken: string;
  onAccountUpdated: (applicationId: string, account: DriverAccountSummary) => void;
  onSessionExpired: () => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

export default function DriverAccountCard({
  application,
  adminToken,
  onAccountUpdated,
  onSessionExpired,
  onNotify,
}: DriverAccountCardProps) {
  const existing = application.driverAccount ?? null;
  const [loginName, setLoginName] = useState(existing?.loginName ?? '');
  const [password, setPassword] = useState('');
  const [enabled, setEnabled] = useState(existing?.enabled ?? true);
  const [saving, setSaving] = useState(false);
  const [lastIssued, setLastIssued] = useState<{ loginName: string; password: string } | null>(null);

  useEffect(() => {
    setLoginName(application.driverAccount?.loginName ?? '');
    setPassword('');
    setEnabled(application.driverAccount?.enabled ?? true);
    setLastIssued(null);
  }, [application.id, application.driverAccount?.loginName, application.driverAccount?.enabled]);

  const handleSave = async () => {
    const cleanLogin = loginName.trim();
    const cleanPass = password.trim();
    if (!cleanLogin) {
      onNotify('請輸入司機網站登入帳號。', 'info');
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

    setSaving(true);
    try {
      const res = await fetch(
        `/api/admin/drivers/${encodeURIComponent(application.id)}/account`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({
            loginName: cleanLogin,
            password: cleanPass,
            enabled,
          }),
        }
      );
      const raw = await res.text();
      let payload: { driverAccount?: DriverAccountSummary; error?: string } = {};
      try {
        payload = raw ? (JSON.parse(raw) as typeof payload) : {};
      } catch {
        onNotify(`伺服器回應異常（HTTP ${res.status}）`, 'error');
        return;
      }
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      if (!res.ok || !payload.driverAccount) {
        onNotify(payload.error || '儲存登入帳戶失敗。', 'error');
        return;
      }
      onAccountUpdated(application.id, payload.driverAccount);
      if (cleanPass.length > 0) {
        setLastIssued({ loginName: payload.driverAccount.loginName, password: cleanPass });
      }
      setPassword('');
      onNotify(
        existing ? '已更新司機網站登入帳戶。' : '已建立司機網站登入帳戶。',
        'success'
      );
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyLoginMsg = async () => {
    if (!lastIssued) return;
    const msg = buildDriverPortalLoginMessage(
      application,
      lastIssued.loginName,
      lastIssued.password
    );
    const ok = await copyToClipboard(msg);
    onNotify(ok ? '已複製登入通知，可貼到 WhatsApp 傳給司機。' : '複製失敗', ok ? 'success' : 'error');
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sm font-bold text-[#0F2D59]">
          <KeyRound className="h-4 w-4 text-[#0057C2]" />
          <span>網站登入帳戶（司機專區）</span>
        </div>
        <span
          className={`text-xs font-semibold ${
            existing
              ? existing.enabled
                ? 'text-[#15803D]'
                : 'text-[#C2410C]'
              : 'text-slate-500'
          }`}
        >
          {existing ? (existing.enabled ? '已啟用' : '已停用') : '未開通'}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor={`drv-login-${application.id}`}
            className="block text-xs font-semibold text-slate-700"
          >
            Login Name（帳號）
          </label>
          <input
            id={`drv-login-${application.id}`}
            type="text"
            placeholder="例如：driver_kk2345"
            value={loginName}
            onChange={(e) => setLoginName(e.target.value)}
            className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
          />
        </div>

        <div>
          <label
            htmlFor={`drv-pass-${application.id}`}
            className="block text-xs font-semibold text-slate-700"
          >
            {existing ? '重設密碼（留空則保留原密碼）' : '初始密碼（至少 6 位）'}
          </label>
          <input
            id={`drv-pass-${application.id}`}
            type="text"
            autoComplete="off"
            placeholder={existing ? '輸入新密碼以重設' : '設定司機登入密碼'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#0057C2]"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-4 w-4 accent-[#0057C2]"
          />
          允許司機登入專區
        </label>

        {existing?.lastLoginAt && (
          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
            最後登入：{formatDateTime(existing.lastLoginAt)}
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0057C2] px-3.5 text-xs font-semibold text-white hover:bg-[#00449E] disabled:opacity-60 cursor-pointer whitespace-nowrap"
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? '儲存中…' : existing ? '更新帳戶' : '建立帳戶'}
        </button>

        {lastIssued && (
          <button
            type="button"
            onClick={() => void handleCopyLoginMsg()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 text-xs font-semibold text-[#166534] hover:bg-emerald-100 cursor-pointer whitespace-nowrap"
          >
            <ClipboardCopy className="h-3.5 w-3.5" />
            複製 WhatsApp 登入通知
          </button>
        )}
      </div>
    </div>
  );
}
