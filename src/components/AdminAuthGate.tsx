import { Lock, ShieldCheck } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { COMPANY_LOGO_SRC, COMPANY_NAME } from '../types/onboarding';

interface AdminAuthGateProps {
  configured: boolean;
  source: 'env' | 'claimed' | 'none';
  onAuthenticated: (token: string, source: 'env' | 'claimed') => void;
}

export default function AdminAuthGate({
  configured,
  source,
  onAuthenticated,
}: AdminAuthGateProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (!configured) {
      if (password.trim().length < 6) {
        setError('請設定至少 6 個字元的專員後台密碼。');
        return;
      }
      if (password !== confirmPassword) {
        setError('兩次輸入的密碼不一致，請重新確認。');
        return;
      }
    } else if (!password) {
      setError('請輸入專員後台密碼。');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = configured ? '/api/admin/login' : '/api/admin/setup';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });

      const payload = (await response.json()) as {
        error?: string;
        token?: string;
        source?: 'env' | 'claimed';
      };

      if (!response.ok || !payload.token) {
        setError(payload.error || '驗證失敗，請再試一次。');
        return;
      }

      setPassword('');
      setConfirmPassword('');
      onAuthenticated(payload.token, payload.source ?? (configured ? (source === 'env' ? 'env' : 'claimed') : 'claimed'));
    } catch {
      setError('無法連線至驗證伺服器，請稍後再試。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="mx-auto flex min-h-[65vh] max-w-md items-center px-4 py-12 sm:px-6 animate-subtle-rise">
      <div className="w-full rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="flex items-center gap-3 border-b border-slate-100 pb-5">
          <img
            src={COMPANY_LOGO_SRC}
            alt={COMPANY_NAME}
            referrerPolicy="no-referrer"
            className="h-10 w-10 rounded-lg border border-slate-200 object-contain p-0.5"
          />
          <div>
            <p className="text-xs font-medium text-slate-500">{COMPANY_NAME}</p>
            <h1 className="text-lg font-bold text-[#0F2D59]">
              {configured ? '專員後台密碼登入' : '首次設定專員後台密碼'}
            </h1>
          </div>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-600">
          {configured
            ? '請輸入專員管理密碼以檢視司機入職資料、開通雙 App 帳戶與調整系統設定。'
            : '系統尚未設定環境變數密碼，請先建立一組專員管理密碼（至少 6 個字元）以啟用後台保護。'}
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="admin-password" className="block text-sm font-semibold text-slate-900">
              {configured ? '管理密碼' : '設定新密碼'}
            </label>
            <input
              id="admin-password"
              type="password"
              autoComplete={configured ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError('');
              }}
              placeholder={configured ? '請輸入密碼' : '至少 6 個字元'}
              className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
            />
          </div>

          {!configured && (
            <div>
              <label htmlFor="admin-password-confirm" className="block text-sm font-semibold text-slate-900">
                再次確認密碼
              </label>
              <input
                id="admin-password-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  setError('');
                }}
                placeholder="請再次輸入相同密碼"
                className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
              />
            </div>
          )}

          {error && (
            <p role="alert" className="rounded-lg border border-[#FDBA74] bg-[#FFF7ED] px-3 py-2.5 text-xs font-medium text-[#9A3412]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0057C2] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#00449E] disabled:opacity-60 cursor-pointer"
          >
            {configured ? <Lock className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
            {submitting ? '驗證中…' : configured ? '登入專員後台' : '建立密碼並進入後台'}
          </button>
        </form>

        <p className="mt-5 text-xs leading-relaxed text-slate-500">
          {source === 'env'
            ? '密碼驗證由伺服器端安全保護；正式部署前可於 Settings > Secrets 管理 ADMIN_PASSWORD。'
            : '密碼僅以雜湊方式保存於伺服器記憶體中，並可隨時於 Settings > Secrets 設定 ADMIN_PASSWORD 固定管理密碼。'}
        </p>
      </div>
    </section>
  );
}
