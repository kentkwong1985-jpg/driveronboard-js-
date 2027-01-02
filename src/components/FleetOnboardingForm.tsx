import { Building2, CheckCircle2, ClipboardCopy, FileText, Trash2, Upload } from 'lucide-react';
import { ChangeEvent, FormEvent, useRef, useState } from 'react';
import { copyToClipboard, formatBytes } from '../lib/storage';
import {
  COMPANY_NAME,
  FLEET_PAYMENT_METHOD_LABELS,
  FleetApplication,
  FleetPaymentMethod,
  SubmitFleetPayload,
} from '../types/onboarding';

interface FleetOnboardingFormProps {
  onGoToLogin: () => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

const MAX_BR_BYTES = 10 * 1024 * 1024;
const MAX_BANK_PROOF_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_EXT_REGEX = /\.(pdf|jpe?g|png|webp)$/i;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('讀取檔案失敗。'));
    reader.readAsDataURL(file);
  });
}

function validateUploadFile(file: File, maxBytes: number, label: string): string | null {
  if (!ALLOWED_MIME_TYPES.has(file.type) && !ALLOWED_EXT_REGEX.test(file.name)) {
    return `${label}僅支援 PDF、JPG、PNG 或 WebP 格式。`;
  }
  if (file.size > maxBytes) {
    const limitMb = Math.round(maxBytes / (1024 * 1024));
    return `${label}檔案大小不可超過 ${limitMb} MB。`;
  }
  return null;
}

export default function FleetOnboardingForm({ onGoToLogin, onNotify }: FleetOnboardingFormProps) {
  const [companyName, setCompanyName] = useState('');
  const [shortName, setShortName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');

  const [paymentMethod, setPaymentMethod] = useState<FleetPaymentMethod>('bank_transfer');
  const [bankName, setBankName] = useState('');
  const [bankAccountName, setBankAccountName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');

  const [brFile, setBrFile] = useState<File | null>(null);
  const [bankProofFile, setBankProofFile] = useState<File | null>(null);
  const brInputRef = useRef<HTMLInputElement | null>(null);
  const bankProofInputRef = useRef<HTMLInputElement | null>(null);

  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<FleetApplication | null>(null);

  const handlePickBr = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const err = validateUploadFile(file, MAX_BR_BYTES, 'BR（商業登記證）');
    if (err) {
      setErrors((prev) => ({ ...prev, brFile: err }));
      onNotify(err, 'error');
      return;
    }
    setErrors((prev) => ({ ...prev, brFile: '' }));
    setBrFile(file);
  };

  const handlePickBankProof = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const err = validateUploadFile(file, MAX_BANK_PROOF_BYTES, '銀行證明相片');
    if (err) {
      setErrors((prev) => ({ ...prev, bankProofFile: err }));
      onNotify(err, 'error');
      return;
    }
    setErrors((prev) => ({ ...prev, bankProofFile: '' }));
    setBankProofFile(file);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: Partial<Record<string, string>> = {};
    if (!companyName.trim()) nextErrors.companyName = '請輸入公司全名。';
    if (!shortName.trim()) nextErrors.shortName = '請輸入車隊簡稱。';
    if (!contactName.trim()) nextErrors.contactName = '請輸入聯絡人姓名。';
    if (!phone.trim()) nextErrors.phone = '請輸入聯絡電話。';

    if (paymentMethod === 'bank_transfer') {
      if (!bankName.trim()) nextErrors.bankName = '請輸入銀行名稱。';
      if (!bankAccountName.trim()) nextErrors.bankAccountName = '請輸入戶口名稱。';
      if (!bankAccountNumber.trim()) nextErrors.bankAccountNumber = '請輸入戶口號碼。';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      const payload: SubmitFleetPayload = {
        companyName: companyName.trim(),
        shortName: shortName.trim(),
        contactName: contactName.trim(),
        phone: phone.trim(),
        paymentMethod,
      };

      if (paymentMethod === 'bank_transfer') {
        payload.bankName = bankName.trim();
        payload.bankAccountName = bankAccountName.trim();
        payload.bankAccountNumber = bankAccountNumber.trim();
        if (bankProofFile) {
          payload.bankProofFileName = bankProofFile.name;
          payload.bankProofFileDataUrl = await readFileAsDataUrl(bankProofFile);
        }
      }

      if (brFile) {
        payload.brFileName = brFile.name;
        payload.brFileDataUrl = await readFileAsDataUrl(brFile);
      }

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
    setPaymentMethod('bank_transfer');
    setBankName('');
    setBankAccountName('');
    setBankAccountNumber('');
    setBrFile(null);
    setBankProofFile(null);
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
            <h2 className="mt-1 text-xl font-bold text-[#0F2D59]">已收到車隊入駐申請</h2>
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
          <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-2.5">
            <span className="text-xs text-slate-500">支付方式</span>
            <span className="font-semibold text-[#0F2D59]">
              {submitted.paymentMethod
                ? FLEET_PAYMENT_METHOD_LABELS[submitted.paymentMethod]
                : '未指定'}
            </span>
          </div>
          {submitted.paymentMethod === 'bank_transfer' && (
            <>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500">銀行名稱</span>
                <span className="font-medium text-slate-900">{submitted.bankName || '—'}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500">戶口名稱</span>
                <span className="font-medium text-slate-900">{submitted.bankAccountName || '—'}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500">戶口號碼</span>
                <span className="font-mono font-medium text-slate-900 tabular-nums">
                  {submitted.bankAccountNumber || '—'}
                </span>
              </div>
            </>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-slate-500">商業登記證（BR）</span>
            <span className="text-xs font-medium text-slate-800 truncate max-w-[260px]">
              {submitted.brDocument ? submitted.brDocument.originalName : '未上傳'}
            </span>
          </div>
          {submitted.paymentMethod === 'bank_transfer' && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500">銀行證明相片</span>
              <span className="text-xs font-medium text-slate-800 truncate max-w-[260px]">
                {submitted.bankProofDocument ? submitted.bankProofDocument.originalName : '未上傳'}
              </span>
            </div>
          )}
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
          填寫基本聯絡與結算支付資料後，我司專員會審批並提供車隊登入帳號，方便日後核對服務費單與上傳發票。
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

        {/* Optional BR Upload */}
        <div className="border-t border-slate-100 pt-5 space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <label htmlFor="fleet-br-file" className="text-sm font-semibold text-slate-900">
              商業登記證（BR）<span className="ml-1 text-xs font-normal text-slate-500">選填</span>
            </label>
            <span className="text-xs text-slate-500">PDF／JPG／PNG／WebP，上限 10 MB</span>
          </div>

          {brFile ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <FileText className="h-4 w-4 shrink-0 text-[#0057C2]" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">{brFile.name}</p>
                  <p className="font-mono text-xs text-slate-500 tabular-nums">
                    {formatBytes(brFile.size)}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => brInputRef.current?.click()}
                  className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  更換
                </button>
                <button
                  type="button"
                  onClick={() => setBrFile(null)}
                  aria-label="移除已選 BR 檔案"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-[#C2410C] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => brInputRef.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-[#F8FAFC] px-4 py-4 text-sm font-medium text-slate-700 hover:border-[#0057C2] hover:bg-[#EFF6FF]/40 transition-colors cursor-pointer"
            >
              <Upload className="h-4 w-4 text-[#0057C2]" />
              <span>選擇 BR 檔案（可稍後由專員協助補件）</span>
            </button>
          )}
          <input
            ref={brInputRef}
            id="fleet-br-file"
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp"
            onChange={handlePickBr}
            className="sr-only"
          />
          {errors.brFile && <p className="text-xs font-medium text-[#C2410C]">{errors.brFile}</p>}
        </div>

        {/* Payment Method */}
        <div className="border-t border-slate-100 pt-5 space-y-4">
          <div>
            <p className="text-sm font-semibold text-slate-900">
              支付方式 <span className="text-[#C2410C]">*</span>
            </p>
            <div className="mt-2 inline-flex rounded-xl bg-slate-100 p-1 w-full sm:w-auto">
              {(['bank_transfer', 'cheque'] as const).map((method) => {
                const active = paymentMethod === method;
                return (
                  <button
                    key={method}
                    type="button"
                    onClick={() => {
                      setPaymentMethod(method);
                      setErrors((prev) => ({
                        ...prev,
                        bankName: '',
                        bankAccountName: '',
                        bankAccountNumber: '',
                        bankProofFile: '',
                      }));
                    }}
                    className={`h-10 flex-1 sm:flex-none rounded-lg px-5 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-white text-[#0F2D59] shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {FLEET_PAYMENT_METHOD_LABELS[method]}
                  </button>
                );
              })}
            </div>
            {paymentMethod === 'cheque' && (
              <p className="mt-2 text-xs text-slate-500">
                將以支票方式結算服務費，無須填寫銀行帳戶資料。
              </p>
            )}
          </div>

          {paymentMethod === 'bank_transfer' && (
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="fleet-bank-name" className="block text-xs font-semibold text-slate-800">
                    銀行名稱 <span className="text-[#C2410C]">*</span>
                  </label>
                  <input
                    id="fleet-bank-name"
                    type="text"
                    placeholder="例如：匯豐銀行 / HSBC"
                    value={bankName}
                    onChange={(e) => {
                      setBankName(e.target.value);
                      setErrors((prev) => ({ ...prev, bankName: '' }));
                    }}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
                  />
                  {errors.bankName && (
                    <p className="mt-1 text-xs font-medium text-[#C2410C]">{errors.bankName}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="fleet-bank-account-name"
                    className="block text-xs font-semibold text-slate-800"
                  >
                    戶口名稱 <span className="text-[#C2410C]">*</span>
                  </label>
                  <input
                    id="fleet-bank-account-name"
                    type="text"
                    placeholder="須與公司收款帳戶一致"
                    value={bankAccountName}
                    onChange={(e) => {
                      setBankAccountName(e.target.value);
                      setErrors((prev) => ({ ...prev, bankAccountName: '' }));
                    }}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
                  />
                  {errors.bankAccountName && (
                    <p className="mt-1 text-xs font-medium text-[#C2410C]">
                      {errors.bankAccountName}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="fleet-bank-account-number"
                  className="block text-xs font-semibold text-slate-800"
                >
                  戶口號碼 <span className="text-[#C2410C]">*</span>
                </label>
                <input
                  id="fleet-bank-account-number"
                  type="text"
                  placeholder="例如：004-123-456789-838"
                  value={bankAccountNumber}
                  onChange={(e) => {
                    setBankAccountNumber(e.target.value);
                    setErrors((prev) => ({ ...prev, bankAccountNumber: '' }));
                  }}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#0057C2] tabular-nums"
                />
                {errors.bankAccountNumber && (
                  <p className="mt-1 text-xs font-medium text-[#C2410C]">
                    {errors.bankAccountNumber}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <label
                    htmlFor="fleet-bank-proof-file"
                    className="text-xs font-semibold text-slate-800"
                  >
                    銀行證明相片（銀行咭／月結單截圖）
                    <span className="ml-1 font-normal text-slate-500">選填</span>
                  </label>
                  <span className="text-[11px] text-slate-500">JPG／PNG／WebP／PDF，上限 5 MB</span>
                </div>
                {bankProofFile ? (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <FileText className="h-4 w-4 shrink-0 text-[#0057C2]" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-slate-900">
                          {bankProofFile.name}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {formatBytes(bankProofFile.size)}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => bankProofInputRef.current?.click()}
                        className="h-7 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        更換
                      </button>
                      <button
                        type="button"
                        onClick={() => setBankProofFile(null)}
                        aria-label="移除銀行證明相片"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 hover:text-[#C2410C] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => bankProofInputRef.current?.click()}
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-white px-3 py-3 text-xs font-medium text-slate-700 hover:border-[#0057C2] transition-colors cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5 text-[#0057C2]" />
                    <span>上傳銀行證明相片（選填）</span>
                  </button>
                )}
                <input
                  ref={bankProofInputRef}
                  id="fleet-bank-proof-file"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf"
                  onChange={handlePickBankProof}
                  className="sr-only"
                />
                {errors.bankProofFile && (
                  <p className="text-xs font-medium text-[#C2410C]">{errors.bankProofFile}</p>
                )}
              </div>
            </div>
          )}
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
