import { Eye, EyeOff, KeyRound, X } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { PortalRole } from '../types/onboarding';

interface ChangePasswordModalProps {
  token: string;
  loginName: string;
  roleLabel: '司機帳號' | '車隊帳號';
  onClose: () => void;
  onTokenRefreshed: (nextToken: string, role: PortalRole) => void;
  onSessionExpired: () => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

const MIN_PASSWORD_LENGTH = 6;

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

export default function ChangePasswordModal({
  token,
  loginName,
  roleLabel,
  onClose,
  onTokenRefreshed,
  onSessionExpired,
  onNotify,
}: ChangePasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorText('');

    if (!currentPassword) {
      setErrorText('請輸入目前密碼。');
      return;
    }
    const trimmedNew = newPassword.trim();
    if (trimmedNew.length < MIN_PASSWORD_LENGTH) {
      setErrorText(`新密碼至少需要 ${MIN_PASSWORD_LENGTH} 個字元。`);
      return;
    }
    if (trimmedNew.length > 128) {
      setErrorText('新密碼長度不可超過 128 個字元。');
      return;
    }
    if (trimmedNew === currentPassword) {
      setErrorText('新密碼不可與目前密碼相同。');
      return;
    }
    if (confirmPassword.trim() !== trimmedNew) {
      setErrorText('兩次輸入的新密碼不一致。');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/portal/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          currentPassword,
          newPassword: trimmedNew,
        }),
      });
      if (res.status === 401) {
        const parsed401 = await readSafeJson<{ code?: string }>(res);
        if (parsed401.data?.code === 'INVALID_CURRENT_PASSWORD') {
          setErrorText(parsed401.error || '目前密碼不正確。');
          return;
        }
        onClose();
        onSessionExpired();
        return;
      }
      const parsed = await readSafeJson<{
        ok?: boolean;
        token?: string;
        role?: PortalRole;
      }>(res);
      if (!parsed.ok || !parsed.data?.token || !parsed.data.role) {
        setErrorText(parsed.error || '修改密碼失敗，請稍後再試。');
        return;
      }

      onTokenRefreshed(parsed.data.token, parsed.data.role);
      onNotify('密碼已更新，其他裝置需使用新密碼重新登入。', 'success');
      onClose();
    } catch {
      setErrorText('無法連線至伺服器。');
    } finally {
      setSubmitting(false);
    }
  };

  const inputType = showPasswords ? 'text' : 'password';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="修改登入密碼"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#0057C2]">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#0F2D59]">修改密碼</h2>
              <p className="text-xs text-slate-500">
                {roleLabel}
                {loginName ? ` · ${loginName}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="關閉視窗"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="portal-current-pw" className="block text-xs font-semibold text-slate-800">
              目前密碼
            </label>
            <input
              id="portal-current-pw"
              type={inputType}
              autoComplete="current-password"
              disabled={submitting}
              placeholder="請輸入目前使用的密碼"
              value={currentPassword}
              onChange={(e) => {
                setCurrentPassword(e.target.value);
                setErrorText('');
              }}
              className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2] disabled:bg-slate-100"
            />
          </div>

          <div>
            <label htmlFor="portal-new-pw" className="block text-xs font-semibold text-slate-800">
              新密碼（至少 {MIN_PASSWORD_LENGTH} 個字元）
            </label>
            <input
              id="portal-new-pw"
              type={inputType}
              autoComplete="new-password"
              disabled={submitting}
              placeholder={`請輸入至少 ${MIN_PASSWORD_LENGTH} 碼新密碼`}
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                setErrorText('');
              }}
              className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2] disabled:bg-slate-100"
            />
          </div>

          <div>
            <label htmlFor="portal-confirm-pw" className="block text-xs font-semibold text-slate-800">
              確認新密碼
            </label>
            <input
              id="portal-confirm-pw"
              type={inputType}
              autoComplete="new-password"
              disabled={submitting}
              placeholder="請再次輸入新密碼"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                setErrorText('');
              }}
              className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2] disabled:bg-slate-100"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowPasswords((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            {showPasswords ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {showPasswords ? '隱藏密碼' : '顯示密碼'}
          </button>

          {errorText && (
            <p role="alert" className="text-xs font-medium text-[#C2410C]">
              {errorText}
            </p>
          )}

          <p className="text-[11px] leading-relaxed text-slate-500">
            修改完成後，您目前視窗會維持登入狀態，其他已登入裝置需使用新密碼重新登入。
          </p>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="h-10 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-10 rounded-lg bg-[#0057C2] px-5 text-xs font-semibold text-white hover:bg-[#00449E] disabled:opacity-60 cursor-pointer"
            >
              {submitting ? '儲存中…' : '確認修改'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
