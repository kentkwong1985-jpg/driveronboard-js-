import { IdCard, Landmark, MapPin, Trash2, Upload, X } from 'lucide-react';
import { ChangeEvent, FormEvent, useRef, useState } from 'react';
import {
  CompressedImageResult,
  compressImageToUnder1Mb,
  formatFileSize,
} from '../lib/imageCompress';
import {
  AFFILIATION_LABELS,
  AFFILIATION_TYPES,
  AffiliationType,
  DriverApplication,
  inferAffiliationType,
  SecondAppConfig,
  SETTLEMENT_LABELS,
  SettlementMethod,
  ThirdAppConfig,
  UpdateDriverProfilePayload,
  VEHICLE_TYPES,
  VehicleType,
} from '../types/onboarding';
import DistrictMultiSelect from './DistrictMultiSelect';

interface EditDriverProfileModalProps {
  application: DriverApplication;
  secondAppConfig: SecondAppConfig;
  thirdAppConfig: ThirdAppConfig;
  existingIdPhotoUrl: string | null;
  existingBankCardPhotoUrl: string | null;
  saving: boolean;
  onClose: () => void;
  onSave: (payload: UpdateDriverProfilePayload) => Promise<void>;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

export default function EditDriverProfileModal({
  application,
  secondAppConfig,
  thirdAppConfig,
  existingIdPhotoUrl,
  existingBankCardPhotoUrl,
  saving,
  onClose,
  onSave,
  onNotify,
}: EditDriverProfileModalProps) {
  const initialAffiliation: AffiliationType = inferAffiliationType(application);
  const initialSettlement: SettlementMethod =
    application.settlementMethod ??
    (initialAffiliation === 'fleet' ? 'fleet_managed' : 'cheque');

  const [driverName, setDriverName] = useState(application.driverName);
  const [phone, setPhone] = useState(application.phone);
  const [secondaryPhone, setSecondaryPhone] = useState(application.secondaryPhone ?? '');
  const [licensePlate, setLicensePlate] = useState(application.licensePlate);
  const [affiliationType, setAffiliationType] = useState<AffiliationType>(initialAffiliation);
  const [fleetName, setFleetName] = useState(
    initialAffiliation === 'fleet' ? application.fleetName : ''
  );
  const [settlementMethod, setSettlementMethod] = useState<SettlementMethod>(
    initialAffiliation === 'fleet'
      ? 'fleet_managed'
      : initialSettlement === 'fleet_managed'
        ? 'cheque'
        : initialSettlement
  );
  const [bankName, setBankName] = useState(application.bankName ?? '');
  const [bankAccountName, setBankAccountName] = useState(application.bankAccountName ?? '');
  const [bankAccountNumber, setBankAccountNumber] = useState(application.bankAccountNumber ?? '');
  const [idNumber, setIdNumber] = useState(application.idNumber ?? '');
  const [vehicleType, setVehicleType] = useState<VehicleType>(application.vehicleType);
  const [familiarDistricts, setFamiliarDistricts] = useState<string[]>(
    application.familiarDistricts ?? []
  );
  const [pddUid, setPddUid] = useState(application.pddUid);
  const [emailOrPhoneConfirmed, setEmailOrPhoneConfirmed] = useState(
    application.emailOrPhoneConfirmed
  );
  const [hkzmAppDownloadedConfirmed, setHkzmAppDownloadedConfirmed] = useState(
    application.hkzmAppDownloadedConfirmed
  );
  const [thirdAppConfirmed, setThirdAppConfirmed] = useState(application.thirdAppConfirmed);

  const [newIdPhoto, setNewIdPhoto] = useState<CompressedImageResult | null>(null);
  const [removeIdPhoto, setRemoveIdPhoto] = useState(false);
  const [compressingIdPhoto, setCompressingIdPhoto] = useState(false);
  const idPhotoInputRef = useRef<HTMLInputElement | null>(null);

  const [newBankPhoto, setNewBankPhoto] = useState<CompressedImageResult | null>(null);
  const [removeBankPhoto, setRemoveBankPhoto] = useState(false);
  const [compressingBankPhoto, setCompressingBankPhoto] = useState(false);
  const bankPhotoInputRef = useRef<HTMLInputElement | null>(null);

  const [errorMsg, setErrorMsg] = useState('');

  const effectiveIdPreview = newIdPhoto
    ? newIdPhoto.dataUrl
    : removeIdPhoto
      ? null
      : existingIdPhotoUrl;
  const effectiveBankPreview = newBankPhoto
    ? newBankPhoto.dataUrl
    : removeBankPhoto
      ? null
      : existingBankCardPhotoUrl;

  const handlePhotoUpload = async (
    e: ChangeEvent<HTMLInputElement>,
    kind: 'id' | 'bank'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isId = kind === 'id';
    if (isId) setCompressingIdPhoto(true);
    else setCompressingBankPhoto(true);
    try {
      const compressed = await compressImageToUnder1Mb(file);
      if (isId) {
        setNewIdPhoto(compressed);
        setRemoveIdPhoto(false);
        onNotify(`已壓縮新身份證相片（${formatFileSize(compressed.compressedBytes)}）`, 'success');
      } else {
        setNewBankPhoto(compressed);
        setRemoveBankPhoto(false);
        onNotify(`已壓縮新銀行咭相片（${formatFileSize(compressed.compressedBytes)}）`, 'success');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '處理相片失敗。', 'error');
    } finally {
      if (isId) {
        setCompressingIdPhoto(false);
        if (idPhotoInputRef.current) idPhotoInputRef.current.value = '';
      } else {
        setCompressingBankPhoto(false);
        if (bankPhotoInputRef.current) bankPhotoInputRef.current.value = '';
      }
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanUid = pddUid.replace(/\D+/g, '');
    if (!driverName.trim() || !phone.trim() || phone.replace(/\D+/g, '').length < 8 || !licensePlate.trim()) {
      setErrorMsg('請完整填寫司機姓名、主要聯絡號碼與車牌號碼。');
      return;
    }
    if (secondaryPhone.trim() && secondaryPhone.replace(/\D+/g, '').length < 8) {
      setErrorMsg('副聯絡號碼格式不正確，若不填寫請留空。');
      return;
    }
    if (affiliationType === 'fleet' && !fleetName.trim()) {
      setErrorMsg('選擇「車隊」時請輸入車隊名稱。');
      return;
    }
    const effectiveSettlement: SettlementMethod =
      affiliationType === 'fleet' ? 'fleet_managed' : settlementMethod;
    const isBankTransfer = affiliationType !== 'fleet' && effectiveSettlement === 'bank_transfer';
    if (
      isBankTransfer &&
      (!bankName.trim() || !bankAccountName.trim() || !bankAccountNumber.trim())
    ) {
      setErrorMsg('選擇銀行過帳時，請完整填寫銀行名稱、戶口名稱與戶口號碼。');
      return;
    }
    if (idNumber.trim() && idNumber.trim().replace(/[^A-Za-z0-9]/g, '').length < 6) {
      setErrorMsg('身份證號碼格式不正確。');
      return;
    }
    if (!cleanUid || cleanUid.length < 5) {
      setErrorMsg('請輸入正確的拼多多商家版純數字帳戶 UID（至少 5 位）。');
      return;
    }

    await onSave({
      driverName: driverName.trim(),
      phone: phone.trim(),
      secondaryPhone: secondaryPhone.trim(),
      licensePlate: licensePlate.trim().toUpperCase(),
      affiliationType,
      fleetName:
        affiliationType === 'personal'
          ? '個人'
          : affiliationType === 'company'
            ? '公司車'
            : fleetName.trim(),
      settlementMethod: effectiveSettlement,
      bankName: isBankTransfer ? bankName.trim() : '',
      bankAccountName: isBankTransfer ? bankAccountName.trim() : '',
      bankAccountNumber: isBankTransfer ? bankAccountNumber.trim() : '',
      idNumber: idNumber.trim().toUpperCase(),
      familiarDistricts,
      vehicleType,
      emailOrPhoneConfirmed,
      pddUid: cleanUid,
      hkzmAppDownloadedConfirmed,
      thirdAppConfirmed,
      ...(newIdPhoto ? { idPhotoDataUrl: newIdPhoto.dataUrl } : {}),
      ...(removeIdPhoto && !newIdPhoto ? { removeIdPhoto: true } : {}),
      ...(isBankTransfer && newBankPhoto ? { bankCardPhotoDataUrl: newBankPhoto.dataUrl } : {}),
      ...(isBankTransfer && removeBankPhoto && !newBankPhoto ? { removeBankCardPhoto: true } : {}),
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="修改司機資料"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-6 backdrop-blur-sm"
      onClick={() => !saving && onClose()}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-6">
          <div>
            <p className="font-mono text-xs text-slate-500">{application.id}</p>
            <h2 className="text-lg font-bold text-[#0F2D59]">修改司機登記資料</h2>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="關閉"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6 space-y-6">
            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-[#FDBA74] bg-[#FFF7ED] px-4 py-3 text-xs font-medium text-[#9A3412]"
              >
                {errorMsg}
              </div>
            )}

            {/* Basic Info */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="edit-name" className="block text-xs font-semibold text-slate-700">
                  司機姓名 *
                </label>
                <input
                  id="edit-name"
                  type="text"
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0057C2]"
                />
              </div>
              <div>
                <label htmlFor="edit-plate" className="block text-xs font-semibold text-slate-700">
                  車牌號碼 *
                </label>
                <input
                  id="edit-plate"
                  type="text"
                  value={licensePlate}
                  onChange={(e) => setLicensePlate(e.target.value.toUpperCase())}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm uppercase text-slate-900 focus:border-[#0057C2] tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="edit-phone" className="block text-xs font-semibold text-slate-700">
                  主要聯絡號碼 *
                </label>
                <input
                  id="edit-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 focus:border-[#0057C2] tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="edit-sec-phone" className="block text-xs font-semibold text-slate-700">
                  副聯絡號碼（選填）
                </label>
                <input
                  id="edit-sec-phone"
                  type="tel"
                  value={secondaryPhone}
                  onChange={(e) => setSecondaryPhone(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 focus:border-[#0057C2] tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="edit-vehicle" className="block text-xs font-semibold text-slate-700">
                  車輛類型 *
                </label>
                <select
                  id="edit-vehicle"
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value as VehicleType)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0057C2]"
                >
                  {VEHICLE_TYPES.map((vt) => (
                    <option key={vt} value={vt}>
                      {vt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="edit-uid" className="block text-xs font-semibold text-slate-700">
                  拼多多商家版 UID *
                </label>
                <input
                  id="edit-uid"
                  type="text"
                  inputMode="numeric"
                  value={pddUid}
                  onChange={(e) => setPddUid(e.target.value.replace(/\D+/g, ''))}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 focus:border-[#0057C2] tabular-nums"
                />
              </div>
            </div>

            {/* Affiliation & Settlement */}
            <div className="space-y-4 border-t border-slate-100 pt-5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F2D59]">
                <Landmark className="h-4 w-4 text-[#0057C2]" />
                <span>個人／公司車／車隊與服務費結算</span>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                {AFFILIATION_TYPES.map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => {
                      setAffiliationType(type);
                      if (type === 'fleet') {
                        setSettlementMethod('fleet_managed');
                      } else if (settlementMethod === 'fleet_managed') {
                        setSettlementMethod('cheque');
                      }
                    }}
                    className={`h-10 rounded-lg border text-sm font-semibold transition-colors cursor-pointer ${
                      affiliationType === type
                        ? 'border-[#0057C2] bg-[#EFF6FF] text-[#0057C2]'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {AFFILIATION_LABELS[type]}
                  </button>
                ))}
              </div>

              {affiliationType === 'fleet' ? (
                <div>
                  <label htmlFor="edit-fleet" className="block text-xs font-semibold text-slate-700">
                    車隊名稱 *
                  </label>
                  <input
                    id="edit-fleet"
                    type="text"
                    value={fleetName}
                    onChange={(e) => setFleetName(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0057C2]"
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    車隊類別將自動標記為「由車隊統一結算」。
                  </p>
                </div>
              ) : (
                <div className="space-y-4 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                  <div className="grid grid-cols-2 gap-2.5">
                    {(['cheque', 'bank_transfer'] as const).map((method) => (
                      <button
                        key={method}
                        type="button"
                        onClick={() => setSettlementMethod(method)}
                        className={`h-9 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          settlementMethod === method
                            ? 'border-[#0057C2] bg-[#EFF6FF] text-[#0057C2]'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {SETTLEMENT_LABELS[method]}
                      </button>
                    ))}
                  </div>

                  {settlementMethod === 'bank_transfer' && (
                    <div className="grid gap-3.5 sm:grid-cols-2">
                      <div>
                        <label htmlFor="edit-bank-name" className="block text-xs font-semibold text-slate-700">
                          銀行名稱 *
                        </label>
                        <input
                          id="edit-bank-name"
                          type="text"
                          value={bankName}
                          onChange={(e) => setBankName(e.target.value)}
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0057C2]"
                        />
                      </div>
                      <div>
                        <label htmlFor="edit-bank-acc-name" className="block text-xs font-semibold text-slate-700">
                          戶口名稱 *
                        </label>
                        <input
                          id="edit-bank-acc-name"
                          type="text"
                          value={bankAccountName}
                          onChange={(e) => setBankAccountName(e.target.value)}
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0057C2]"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label htmlFor="edit-bank-acc-no" className="block text-xs font-semibold text-slate-700">
                          戶口號碼 *
                        </label>
                        <input
                          id="edit-bank-acc-no"
                          type="text"
                          value={bankAccountNumber}
                          onChange={(e) => setBankAccountNumber(e.target.value)}
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 focus:border-[#0057C2] tabular-nums"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <p className="mb-1.5 text-xs font-semibold text-slate-700">
                          銀行咭相片（自動壓縮至 1 MB 內）
                        </p>
                        <input
                          ref={bankPhotoInputRef}
                          id="edit-bank-photo-input"
                          type="file"
                          accept="image/*"
                          onChange={(e) => void handlePhotoUpload(e, 'bank')}
                          className="sr-only"
                        />
                        <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-center">
                          {effectiveBankPreview ? (
                            <img
                              src={effectiveBankPreview}
                              alt="銀行咭相片"
                              className="h-20 w-full rounded border border-slate-200 object-contain sm:w-32"
                            />
                          ) : (
                            <div className="flex h-20 w-full items-center justify-center rounded border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-400 sm:w-32">
                              未上傳
                            </div>
                          )}
                          <div className="flex flex-wrap gap-2">
                            <label
                              htmlFor="edit-bank-photo-input"
                              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Upload className="h-3.5 w-3.5" />
                              {compressingBankPhoto
                                ? '壓縮中…'
                                : effectiveBankPreview
                                  ? '更換相片'
                                  : '上傳相片'}
                            </label>
                            {effectiveBankPreview && (
                              <button
                                type="button"
                                onClick={() => {
                                  setNewBankPhoto(null);
                                  setRemoveBankPhoto(true);
                                }}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-[#C2410C] hover:bg-[#FFF7ED] cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                移除
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* ID Info */}
            <div className="space-y-3 border-t border-slate-100 pt-5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F2D59]">
                <IdCard className="h-4 w-4 text-[#0057C2]" />
                <span>身份證資料</span>
              </div>
              <div>
                <label htmlFor="edit-id-number" className="block text-xs font-semibold text-slate-700">
                  身份證號碼
                </label>
                <input
                  id="edit-id-number"
                  type="text"
                  value={idNumber}
                  onChange={(e) => setIdNumber(e.target.value.toUpperCase())}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm uppercase text-slate-900 focus:border-[#0057C2] tabular-nums"
                />
              </div>

              <div>
                <p className="mb-1.5 text-xs font-semibold text-slate-700">
                  身份證相片（自動壓縮至 1 MB 內）
                </p>
                <input
                  ref={idPhotoInputRef}
                  id="edit-id-photo-input"
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handlePhotoUpload(e, 'id')}
                  className="sr-only"
                />
                <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 sm:flex-row sm:items-center">
                  {effectiveIdPreview ? (
                    <img
                      src={effectiveIdPreview}
                      alt="身份證相片"
                      className="h-20 w-full rounded border border-slate-200 bg-white object-contain sm:w-32"
                    />
                  ) : (
                    <div className="flex h-20 w-full items-center justify-center rounded border border-dashed border-slate-300 bg-white text-xs text-slate-400 sm:w-32">
                      未上傳
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <label
                      htmlFor="edit-id-photo-input"
                      className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {compressingIdPhoto
                        ? '壓縮中…'
                        : effectiveIdPreview
                          ? '更換相片'
                          : '上傳相片'}
                    </label>
                    {effectiveIdPreview && (
                      <button
                        type="button"
                        onClick={() => {
                          setNewIdPhoto(null);
                          setRemoveIdPhoto(true);
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-[#C2410C] hover:bg-[#FFF7ED] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        移除
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Familiar Districts */}
            <div className="space-y-2.5 border-t border-slate-100 pt-5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F2D59]">
                <MapPin className="h-4 w-4 text-[#0057C2]" />
                <span>司機熟悉的行政區（選填，可多選）</span>
              </div>
              <DistrictMultiSelect
                selected={familiarDistricts}
                onChange={setFamiliarDistricts}
                compact
                emptyHint="未選擇熟悉的行政區"
              />
            </div>

            {/* Confirmation Checkboxes */}
            <div className="space-y-2 border-t border-slate-100 pt-5">
              <p className="text-xs font-bold text-[#0F2D59]">司機確認項目</p>
              <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={emailOrPhoneConfirmed}
                  onChange={(e) => setEmailOrPhoneConfirmed(e.target.checked)}
                  className="h-4 w-4 accent-[#0057C2]"
                />
                <span>已確認使用未曾註冊過拼多多商家版的電郵／號碼</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={hkzmAppDownloadedConfirmed}
                  onChange={(e) => setHkzmAppDownloadedConfirmed(e.target.checked)}
                  className="h-4 w-4 accent-[#0057C2]"
                />
                <span>已確認下載並安裝「{secondAppConfig.name}」</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={thirdAppConfirmed}
                  onChange={(e) => setThirdAppConfirmed(e.target.checked)}
                  className="h-4 w-4 accent-[#0057C2]"
                />
                <span>已確認下載並安裝「{thirdAppConfig.name}」</span>
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-[#F8FAFC] px-5 py-3.5 sm:px-6">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="h-10 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving || compressingIdPhoto || compressingBankPhoto}
              className="h-10 rounded-lg bg-[#0057C2] px-5 text-xs font-semibold text-white hover:bg-[#00449E] disabled:opacity-60 cursor-pointer"
            >
              {saving ? '儲存中…' : '儲存司機資料'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
