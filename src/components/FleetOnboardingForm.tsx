import { Building2, CheckCircle2, ClipboardCopy } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { copyToClipboard } from '../lib/storage';
import { COMPANY_NAME, FleetApplication, SubmitFleetPayload } from '../types/onboarding';

interface FleetOnboardingFormProps {
  onGoToLogin: () => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

export default function FleetOnboardingForm({ onGoToLogin, onNotify }: FleetOnboardingFormProps) {
  const [companyName, setCompanyName] = useState('');
  const [shortName, setShortName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [errors, setErrors] = useState<Partial<Record<keyof SubmitFleetPayload, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<FleetApplication | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: Partial<Record<keyof SubmitFleetPayload, string>> = {};
    if (!companyName.trim()) nextErrors.companyName = '請輸入公司全名。';
    if (!shortName.trim()) nextErrors.shortName = '請輸入車隊簡稱。';
    if (!contactName.trim()) nextErrors.contactName = '請輸入聯絡人姓名。';
    if (!phone.trim()) nextErrors.phone = '請輸入聯絡電話。';

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      const payload: SubmitFleetPayload = {
        companyName: companyName.trim(),
        shortName: shortName.trim(),
        contactName: contactName.trim(),
        phone: phone.trim(),
      };
      const res = await fetch('/api/fleets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const raw = await res.text();
      let data: { fleet?: FleetApplication; error?: string } = {};
      if (raw) {
        try {
          data = JSON.parse(raw) as { fleet?: FleetApplication; error?: string };
        } catch {
          data = {};
        }
      }
      if (!res.ok || !data.fleet) {
        onNotify(data.error || '提交車隊入駐申請失敗，請稍後再試。', 'error');
        return;
      }
      setSubmitted(data.fleet);
      onNotify('車隊入駐申請已送出，等待專員審批。', 'success');
    } catch {
      onNotify('無法連線至伺服器，請確認網路後再試。', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setSubmitted(null);
    setCompanyName('');
    setShortName('');
    setContactName('');
    setPhone('');
    setErrors({});
  };

  const handleCopyId = async () => {
    if (!submitted) return;
    const ok = await copyToClipboard(submitted.id);
    onNotify(ok ? '已複製車隊申請編號。' : '複製失敗，請手動選取。', ok ? 'success' : 'error');
  };

  if (submitted) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[#15803D]" />
          <div>
            <p className="text-xs font-semibold text-[#15803D]">申請已送出</p>
            <h2 className="mt-1 text-xl font-bold text-[#0F2D59]">
              已收到車隊入駐申請
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              {COMPANY_NAME} 專員將於審核資料後為您開通車隊專區登入帳號，並透過聯絡電話通知您。
            </p>
          </div>
        </div>

        <div className="mt-6 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-2.5 text-sm">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-2.5">
            <span className="text-xs text-slate-500">車隊編號</span>
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-[#0F2D59] tabular-nums">{submitted.id}</span>
              <button
                type="button"
                onClick={() => void handleCopyId()}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <ClipboardCopy className="h-3 w-3" />
                複製
              </button>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-slate-500">公司名稱</span>
            <span className="font-medium text-slate-900 text-right">{submitted.companyName}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-slate-500">車隊簡稱</span>
            <span className="font-medium text-slate-900">{submitted.shortName}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-slate-500">聯絡人</span>
            <span className="font-medium text-slate-900">{submitted.contactName}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-slate-500">聯絡電話</span>
            <span className="font-mono font-medium text-slate-900 tabular-nums">{submitted.phone}</span>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={handleReset}
            className="h-11 rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            提交另一間車隊
          </button>
          <button
            type="button"
            onClick={onGoToLogin}
            className="h-11 rounded-lg bg-[#0057C2] px-5 text-sm font-semibold text-white hover:bg-[#00449E] cursor-pointer"
          >
            前往登入專區
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Building2 className="h-3.5 w-3.5 text-[#0057C2]" />
          <span>{COMPANY_NAME}</span>
          <span aria-hidden="true">·</span>
          <span>合作車隊入駐</span>
        </div>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#0F2D59] sm:text-3xl">
          車隊入駐申請
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
          填寫基本聯絡資料後，我司專員會審批並提供車隊登入帳號，方便日後核對服務費單與上傳發票。
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-5"
      >
        <div>
          <label htmlFor="fleet-company" className="block text-sm font-semibold text-slate-900">
            公司名稱 <span className="text-[#C2410C]">*</span>
          </label>
          <input
            id="fleet-company"
            type="text"
            placeholder="例如：迅達物流運輸有限公司"
            value={companyName}
            onChange={(e) => {
              setCompanyName(e.target.value);
              setErrors((prev) => ({ ...prev, companyName: '' }));
            }}
            className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
          />
          {errors.companyName && (
            <p className="mt-1 text-xs font-medium text-[#C2410C]">{errors.companyName}</p>
          )}
        </div>

        <div>
          <label htmlFor="fleet-short" className="block text-sm font-semibold text-slate-900">
            車隊簡稱 <span className="text-[#C2410C]">*</span>
          </label>
          <input
            id="fleet-short"
            type="text"
            placeholder="例如：迅達車隊"
            value={shortName}
            onChange={(e) => {
              setShortName(e.target.value);
              setErrors((prev) => ({ ...prev, shortName: '' }));
            }}
            className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
          />
          {errors.shortName && (
            <p className="mt-1 text-xs font-medium text-[#C2410C]">{errors.shortName}</p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="fleet-contact" className="block text-sm font-semibold text-slate-900">
              聯絡人 <span className="text-[#C2410C]">*</span>
            </label>
            <input
              id="fleet-contact"
              type="text"
              placeholder="例如：陳經理"
              value={contactName}
              onChange={(e) => {
                setContactName(e.target.value);
                setErrors((prev) => ({ ...prev, contactName: '' }));
              }}
              className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
            />
            {errors.contactName && (
              <p className="mt-1 text-xs font-medium text-[#C2410C]">{errors.contactName}</p>
            )}
          </div>

          <div>
            <label htmlFor="fleet-phone" className="block text-sm font-semibold text-slate-900">
              聯絡電話 <span className="text-[#C2410C]">*</span>
            </label>
            <input
              id="fleet-phone"
              type="tel"
              placeholder="例如：9123 4567"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setErrors((prev) => ({ ...prev, phone: '' }));
              }}
              className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#0057C2] tabular-nums"
            />
            {errors.phone && (
              <p className="mt-1 text-xs font-medium text-[#C2410C]">{errors.phone}</p>
            )}
          </div>
        </div>

        <div className="border-t border-slate-100 pt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-500">
            核准開通後，請由上方「登入專區」登入查閱單據並上傳發票。
          </p>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-11 shrink-0 items-center justify-center rounded-lg bg-[#0057C2] px-6 text-sm font-semibold text-white hover:bg-[#00449E] disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            {submitting ? '送出中…' : '送出車隊入駐申請'}
          </button>
        </div>
      </form>
    </div>
  );
}
