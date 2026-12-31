import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ChangeEvent, DragEvent, useMemo, useRef, useState } from 'react';
import { formatBytes } from '../lib/storage';
import {
  DriverApplication,
  FleetApplication,
  inferAffiliationType,
  ServiceStatement,
  StatementTargetType,
} from '../types/onboarding';

interface BulkUploadStatementsModalProps {
  adminToken: string;
  applications: DriverApplication[];
  fleets: FleetApplication[];
  onClose: () => void;
  onStatementCreated: (statement: ServiceStatement) => void;
  onSessionExpired: () => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

type RowStatus = 'idle' | 'uploading' | 'success' | 'error';

interface DraftStatementRow {
  rowId: string;
  targetId: string;
  amount: string;
  customPeriodTitle: string;
  customRemark: string;
  showOverride: boolean;
  file: File | null;
  matchHint: string;
  matchWarning: boolean;
  rowStatus: RowStatus;
  errorMessage: string;
  createdId?: string;
}

const MAX_BATCH_ROWS = 50;
const MAX_PDF_BYTES = 10 * 1024 * 1024;

function normalizeMatchText(value: string): string {
  return value.toLowerCase().replace(/[\s_\-.()[\]{}（）【】]+/g, '');
}

function isValidPdfFile(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('讀取 PDF 檔案失敗。'));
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

function parseAmountValue(raw: string): number {
  const cleaned = raw.replace(/HK\$|\$|,|\s+/gi, '').trim();
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function createRowId(): string {
  return `row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createEmptyRow(defaultTargetId = ''): DraftStatementRow {
  return {
    rowId: createRowId(),
    targetId: defaultTargetId,
    amount: '',
    customPeriodTitle: '',
    customRemark: '',
    showOverride: false,
    file: null,
    matchHint: '',
    matchWarning: false,
    rowStatus: 'idle',
    errorMessage: '',
  };
}

function matchDriverFromFilename(
  fileName: string,
  applications: DriverApplication[]
): { targetId: string; hint: string; warning: boolean } {
  const baseName = fileName.replace(/\.pdf$/i, '');
  const normalizedName = normalizeMatchText(baseName);
  if (!normalizedName) {
    return { targetId: '', hint: '請手動選擇司機', warning: true };
  }

  // 1. Match application ID (most precise)
  const idMatches = applications.filter((app) => {
    const idNorm = normalizeMatchText(app.id);
    return idNorm.length >= 4 && normalizedName.includes(idNorm);
  });
  if (idMatches.length === 1) {
    return {
      targetId: idMatches[0].id,
      hint: `依案件編號配對`,
      warning: false,
    };
  }
  if (idMatches.length > 1) {
    return {
      targetId: '',
      hint: '檔名符合多筆案件編號，請手動選擇',
      warning: true,
    };
  }

  // 2. Match license plate (length >= 3)
  const plateMatches = applications.filter((app) => {
    const plateNorm = normalizeMatchText(app.licensePlate);
    return plateNorm.length >= 3 && normalizedName.includes(plateNorm);
  });
  if (plateMatches.length === 1) {
    return {
      targetId: plateMatches[0].id,
      hint: `依車牌 ${plateMatches[0].licensePlate} 配對`,
      warning: false,
    };
  }
  if (plateMatches.length > 1) {
    return {
      targetId: '',
      hint: '檔名符合多個車牌，請手動選擇',
      warning: true,
    };
  }

  // 3. Match driver name (length >= 2)
  const nameMatches = applications.filter((app) => {
    const driverNorm = normalizeMatchText(app.driverName);
    return driverNorm.length >= 2 && normalizedName.includes(driverNorm);
  });
  if (nameMatches.length === 1) {
    return {
      targetId: nameMatches[0].id,
      hint: `依姓名 ${nameMatches[0].driverName} 配對`,
      warning: false,
    };
  }
  if (nameMatches.length > 1) {
    return {
      targetId: '',
      hint: '檔名符合多位司機姓名，請手動選擇',
      warning: true,
    };
  }

  return {
    targetId: '',
    hint: '未能自動配對，請手動選擇司機',
    warning: true,
  };
}

function matchFleetFromFilename(
  fileName: string,
  fleets: FleetApplication[]
): { targetId: string; hint: string; warning: boolean } {
  const baseName = fileName.replace(/\.pdf$/i, '');
  const normalizedName = normalizeMatchText(baseName);
  if (!normalizedName) {
    return { targetId: '', hint: '請手動選擇車隊', warning: true };
  }

  // 1. Match fleet ID
  const idMatches = fleets.filter((f) => {
    const idNorm = normalizeMatchText(f.id);
    return idNorm.length >= 4 && normalizedName.includes(idNorm);
  });
  if (idMatches.length === 1) {
    return { targetId: idMatches[0].id, hint: '依車隊編號配對', warning: false };
  }
  if (idMatches.length > 1) {
    return { targetId: '', hint: '檔名符合多筆車隊編號，請手動選擇', warning: true };
  }

  // 2. Match fleet shortName
  const shortMatches = fleets.filter((f) => {
    const sNorm = normalizeMatchText(f.shortName);
    return sNorm.length >= 2 && normalizedName.includes(sNorm);
  });
  if (shortMatches.length === 1) {
    return {
      targetId: shortMatches[0].id,
      hint: `依車隊簡稱 ${shortMatches[0].shortName} 配對`,
      warning: false,
    };
  }
  if (shortMatches.length > 1) {
    return { targetId: '', hint: '檔名符合多個車隊簡稱，請手動選擇', warning: true };
  }

  // 3. Match fleet companyName
  const compMatches = fleets.filter((f) => {
    const cNorm = normalizeMatchText(f.companyName);
    return cNorm.length >= 2 && normalizedName.includes(cNorm);
  });
  if (compMatches.length === 1) {
    return {
      targetId: compMatches[0].id,
      hint: `依公司名稱 ${compMatches[0].companyName} 配對`,
      warning: false,
    };
  }
  if (compMatches.length > 1) {
    return { targetId: '', hint: '檔名符合多間車隊公司，請手動選擇', warning: true };
  }

  return { targetId: '', hint: '未能自動配對，請手動選擇車隊', warning: true };
}

function getRowValidationError(
  row: DraftStatementRow,
  defaultPeriodTitle: string,
  targetType: StatementTargetType
): string | null {
  if (!row.targetId) return targetType === 'fleet' ? '請選擇車隊' : '請選擇司機';
  const effectiveTitle = row.customPeriodTitle.trim() || defaultPeriodTitle.trim();
  if (!effectiveTitle) return '請填寫統一或個別期數標題';
  if (!row.file) return '請上傳 PDF';
  if (!isValidPdfFile(row.file)) return '僅支援 PDF';
  if (row.file.size > MAX_PDF_BYTES) return '超過 10 MB 上限';
  return null;
}

export default function BulkUploadStatementsModal({
  adminToken,
  applications,
  fleets,
  onClose,
  onStatementCreated,
  onSessionExpired,
  onNotify,
}: BulkUploadStatementsModalProps) {
  const eligibleDrivers = useMemo(
    () => applications.filter((app) => inferAffiliationType(app) !== 'fleet'),
    [applications]
  );

  const [targetType, setTargetType] = useState<StatementTargetType>(() =>
    eligibleDrivers.length > 0 ? 'driver' : fleets.length > 0 ? 'fleet' : 'driver'
  );
  const [defaultPeriodTitle, setDefaultPeriodTitle] = useState('');
  const [defaultRemark, setDefaultRemark] = useState('');
  const [rows, setRows] = useState<DraftStatementRow[]>(() => [createEmptyRow('')]);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const multiFileInputRef = useRef<HTMLInputElement | null>(null);

  const handleSwitchTargetType = (nextType: StatementTargetType) => {
    if (uploading || nextType === targetType) return;
    setTargetType(nextType);
    setRows((prev) =>
      prev.map((row) => {
        if (row.rowStatus === 'success') return row;
        if (!row.file) {
          return {
            ...row,
            targetId: '',
            matchHint: '',
            matchWarning: false,
            rowStatus: row.rowStatus === 'error' ? 'idle' : row.rowStatus,
            errorMessage: '',
          };
        }
        const rematch =
          nextType === 'fleet'
            ? matchFleetFromFilename(row.file.name, fleets)
            : matchDriverFromFilename(row.file.name, eligibleDrivers);
        return {
          ...row,
          targetId: rematch.targetId,
          matchHint: rematch.hint,
          matchWarning: rematch.warning,
          rowStatus: row.rowStatus === 'error' ? 'idle' : row.rowStatus,
          errorMessage: '',
        };
      })
    );
  };

  const summary = useMemo(() => {
    let readyCount = 0;
    let incompleteCount = 0;
    let successCount = 0;
    let errorCount = 0;
    let totalAmount = 0;
    let hasUnsavedData = false;

    for (const row of rows) {
      totalAmount += parseAmountValue(row.amount);
      if (row.rowStatus === 'success') {
        successCount += 1;
        continue;
      }
      if (
        row.file ||
        row.targetId ||
        row.amount.trim() ||
        row.customPeriodTitle.trim() ||
        row.customRemark.trim()
      ) {
        hasUnsavedData = true;
      }
      if (row.rowStatus === 'error') {
        errorCount += 1;
      }
      const err = getRowValidationError(row, defaultPeriodTitle, targetType);
      if (!err) {
        readyCount += 1;
      } else {
        incompleteCount += 1;
      }
    }

    return {
      totalRows: rows.length,
      readyCount,
      incompleteCount,
      successCount,
      errorCount,
      totalAmount,
      hasUnsavedData,
    };
  }, [rows, defaultPeriodTitle, targetType]);

  const updateRow = (rowId: string, patch: Partial<DraftStatementRow>) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        return {
          ...row,
          ...patch,
          // Reset error status when user edits a failed row so it can be retried cleanly
          rowStatus: row.rowStatus === 'error' ? 'idle' : row.rowStatus,
          errorMessage: row.rowStatus === 'error' ? '' : row.errorMessage,
        };
      })
    );
  };

  const handleAddRow = () => {
    if (rows.length >= MAX_BATCH_ROWS) {
      onNotify(`單批最多支援 ${MAX_BATCH_ROWS} 筆紀錄。`, 'info');
      return;
    }
    setRows((prev) => [...prev, createEmptyRow('')]);
  };

  const handleDuplicateRow = (row: DraftStatementRow) => {
    if (rows.length >= MAX_BATCH_ROWS) {
      onNotify(`單批最多支援 ${MAX_BATCH_ROWS} 筆紀錄。`, 'info');
      return;
    }
    const copy: DraftStatementRow = {
      ...createEmptyRow(row.targetId),
      amount: row.amount,
      customPeriodTitle: row.customPeriodTitle,
      customRemark: row.customRemark,
      showOverride: row.showOverride,
      file: null,
      matchHint: '已複製資料，請選擇新 PDF',
      matchWarning: true,
    };
    setRows((prev) => {
      const idx = prev.findIndex((item) => item.rowId === row.rowId);
      if (idx === -1) return [...prev, copy];
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  };

  const handleRemoveRow = (rowId: string) => {
    setRows((prev) => {
      const next = prev.filter((r) => r.rowId !== rowId);
      return next.length > 0 ? next : [createEmptyRow('')];
    });
  };

  const handleClearSuccessRows = () => {
    setRows((prev) => {
      const next = prev.filter((r) => r.rowStatus !== 'success');
      return next.length > 0 ? next : [createEmptyRow('')];
    });
  };

  const handleClearAllRows = () => {
    setRows([createEmptyRow('')]);
    setUploadProgress(null);
    setConfirmClearAll(false);
  };

  const ingestMultipleFiles = (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const validFiles: File[] = [];
    const rejectedNames: string[] = [];

    for (const file of incoming) {
      if (!isValidPdfFile(file)) {
        rejectedNames.push(`${file.name}（非 PDF）`);
        continue;
      }
      if (file.size > MAX_PDF_BYTES) {
        rejectedNames.push(`${file.name}（超過 10 MB）`);
        continue;
      }
      validFiles.push(file);
    }

    if (rejectedNames.length > 0) {
      const preview = rejectedNames.slice(0, 3).join('、');
      const suffix = rejectedNames.length > 3 ? ` 等 ${rejectedNames.length} 個檔案` : '';
      onNotify(`已略過不符合規定的檔案：${preview}${suffix}`, 'error');
    }

    if (validFiles.length === 0) return;

    let matchedCount = 0;
    let unmatchedCount = 0;
    let droppedForLimit = 0;

    setRows((prev) => {
      const isSinglePristineBlank =
        prev.length === 1 &&
        prev[0].rowStatus === 'idle' &&
        !prev[0].file &&
        !prev[0].targetId &&
        !prev[0].amount.trim() &&
        !prev[0].customPeriodTitle.trim() &&
        !prev[0].customRemark.trim();

      const base = isSinglePristineBlank ? [] : [...prev];
      const available = Math.max(0, MAX_BATCH_ROWS - base.length);
      const accepted = validFiles.slice(0, available);
      droppedForLimit = validFiles.length - accepted.length;

      const added: DraftStatementRow[] = accepted.map((file) => {
        const match =
          targetType === 'fleet'
            ? matchFleetFromFilename(file.name, fleets)
            : matchDriverFromFilename(file.name, eligibleDrivers);
        if (match.targetId) matchedCount += 1;
        else unmatchedCount += 1;
        return {
          ...createEmptyRow(match.targetId),
          file,
          matchHint: match.hint,
          matchWarning: match.warning,
        };
      });

      const next = [...base, ...added];
      return next.length > 0 ? next : [createEmptyRow('')];
    });

    const parts: string[] = [];
    if (matchedCount > 0) parts.push(`自動配對 ${matchedCount} 筆`);
    if (unmatchedCount > 0) {
      parts.push(`需手動選${targetType === 'fleet' ? '車隊' : '司機'} ${unmatchedCount} 筆`);
    }
    if (droppedForLimit > 0) parts.push(`超過上限略過 ${droppedForLimit} 筆`);
    if (parts.length > 0) {
      onNotify(`已加入 PDF：${parts.join('，')}。`, unmatchedCount > 0 ? 'info' : 'success');
    }
  };

  const handleMultiFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      ingestMultipleFiles(e.target.files);
    }
    if (multiFileInputRef.current) multiFileInputRef.current.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (uploading) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      ingestMultipleFiles(e.dataTransfer.files);
    }
  };

  const handlePickRowFile = (row: DraftStatementRow, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isValidPdfFile(file)) {
      onNotify('服務費單僅支援 PDF 格式。', 'error');
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      onNotify('PDF 檔案大小不可超過 10 MB。', 'error');
      return;
    }
    if (!row.targetId) {
      const match =
        targetType === 'fleet'
          ? matchFleetFromFilename(file.name, fleets)
          : matchDriverFromFilename(file.name, eligibleDrivers);
      updateRow(row.rowId, {
        file,
        targetId: match.targetId,
        matchHint: match.hint,
        matchWarning: match.warning,
      });
    } else {
      updateRow(row.rowId, {
        file,
        matchHint: '',
        matchWarning: false,
      });
    }
  };

  const handleRequestClose = () => {
    if (uploading) return;
    if (summary.hasUnsavedData && !confirmClose) {
      setConfirmClose(true);
      return;
    }
    onClose();
  };

  const handleUploadBatch = async (onlyFailed = false) => {
    if (uploading) return;

    const candidates = rows.filter((row) => {
      if (row.rowStatus === 'success') return false;
      if (onlyFailed && row.rowStatus !== 'error') return false;
      return !getRowValidationError(row, defaultPeriodTitle, targetType);
    });

    if (candidates.length === 0) {
      onNotify(
        `沒有可上傳的就緒單據，請確認期數標題、${targetType === 'fleet' ? '車隊' : '司機'}及 PDF 檔案。`,
        'info'
      );
      return;
    }

    setConfirmClose(false);
    setConfirmClearAll(false);
    setUploading(true);
    setUploadProgress({ done: 0, total: candidates.length });

    let succeeded = 0;
    let failed = 0;
    let abortedForAuth = false;

    for (let i = 0; i < candidates.length; i += 1) {
      const row = candidates[i];
      if (!row.file) continue;

      const effectiveTitle = row.customPeriodTitle.trim() || defaultPeriodTitle.trim();
      const effectiveRemark = row.customRemark.trim() || defaultRemark.trim();

      setRows((prev) =>
        prev.map((item) =>
          item.rowId === row.rowId ? { ...item, rowStatus: 'uploading', errorMessage: '' } : item
        )
      );

      try {
        const fileDataUrl = await readFileAsDataUrl(row.file);
        const res = await fetch('/api/admin/statements', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify(
            targetType === 'fleet'
              ? {
                  targetType: 'fleet',
                  fleetId: row.targetId,
                  periodTitle: effectiveTitle,
                  amount: row.amount.trim(),
                  remark: effectiveRemark,
                  fileName: row.file.name,
                  fileDataUrl,
                }
              : {
                  targetType: 'driver',
                  applicationId: row.targetId,
                  periodTitle: effectiveTitle,
                  amount: row.amount.trim(),
                  remark: effectiveRemark,
                  fileName: row.file.name,
                  fileDataUrl,
                }
          ),
        });

        const parsed = await readSafeJson<{ statement?: ServiceStatement }>(res);

        if (res.status === 401) {
          abortedForAuth = true;
          setRows((prev) =>
            prev.map((item) =>
              item.rowId === row.rowId
                ? { ...item, rowStatus: 'error', errorMessage: '登入已過期，請重新登入後再試。' }
                : item
            )
          );
          onSessionExpired();
          break;
        }

        if (!parsed.ok || !parsed.data?.statement) {
          failed += 1;
          setRows((prev) =>
            prev.map((item) =>
              item.rowId === row.rowId
                ? {
                    ...item,
                    rowStatus: 'error',
                    errorMessage: parsed.error || '上傳失敗，請確認檔案與欄位。',
                  }
                : item
            )
          );
        } else {
          succeeded += 1;
          const created = parsed.data.statement;
          onStatementCreated(created);
          setRows((prev) =>
            prev.map((item) =>
              item.rowId === row.rowId
                ? {
                    ...item,
                    rowStatus: 'success',
                    errorMessage: '',
                    createdId: created.id,
                    showOverride: false,
                  }
                : item
            )
          );
        }
      } catch {
        failed += 1;
        setRows((prev) =>
          prev.map((item) =>
            item.rowId === row.rowId
              ? { ...item, rowStatus: 'error', errorMessage: '連線失敗，請稍後重試。' }
              : item
          )
        );
      }

      setUploadProgress({ done: i + 1, total: candidates.length });
    }

    setUploading(false);

    if (abortedForAuth) return;

    const remainingIncomplete = rows.filter(
      (r) => !candidates.some((c) => c.rowId === r.rowId) && r.rowStatus !== 'success'
    ).length;

    if (failed === 0 && remainingIncomplete === 0) {
      onNotify(`批量上傳完成，共發佈 ${succeeded} 筆服務費單。`, 'success');
      onClose();
    } else if (failed === 0) {
      onNotify(`已成功上傳 ${succeeded} 筆；尚有 ${remainingIncomplete} 筆未補齊資料。`, 'success');
    } else {
      onNotify(`已成功 ${succeeded} 筆，失敗 ${failed} 筆。請檢查紅字提示後重試。`, 'error');
    }
  };

  const progressPct =
    uploadProgress && uploadProgress.total > 0
      ? Math.round((uploadProgress.done / uploadProgress.total) * 100)
      : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="批量上傳服務費單"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-5 backdrop-blur-sm"
      onClick={handleRequestClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
          <div>
            <h2 className="text-lg font-bold text-[#0F2D59]">批量上傳服務費單 PDF</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              支援個人／公司司機與車隊服務費單批量發佈，拖放多份 PDF 自動配對並支援逐列覆寫與失敗重試（單批上限 {MAX_BATCH_ROWS} 筆）
            </p>
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={handleRequestClose}
            aria-label="關閉視窗"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Workspace Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 sm:px-6">
          {/* Target Type Switcher */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="inline-flex rounded-xl bg-slate-100 p-1 w-fit">
              <button
                type="button"
                disabled={uploading}
                onClick={() => handleSwitchTargetType('driver')}
                className={`h-9 rounded-lg px-4 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                  targetType === 'driver'
                    ? 'bg-white text-[#0F2D59] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                個人司機（{eligibleDrivers.length}）
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={() => handleSwitchTargetType('fleet')}
                className={`h-9 rounded-lg px-4 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                  targetType === 'fleet'
                    ? 'bg-white text-[#0F2D59] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                車隊（{fleets.length}）
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              {targetType === 'driver'
                ? '已自動排除隸屬車隊的司機（其服務費單由所屬車隊統一提供）'
                : '車隊確認單據後，需上傳發票供財務核對並過帳'}
            </p>
          </div>

          {/* Shared Default Fields */}
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#0F2D59]">統一預設資料（套用至未個別覆寫的列）</p>
              <span className="text-[11px] text-slate-500">單列留空即沿用此設定</span>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="bulk-period" className="block text-xs font-semibold text-slate-800">
                  統一期數 / 標題 *
                </label>
                <input
                  id="bulk-period"
                  type="text"
                  disabled={uploading}
                  placeholder="例如：2026年12月 第1期"
                  value={defaultPeriodTitle}
                  onChange={(e) => setDefaultPeriodTitle(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2] disabled:bg-slate-100"
                />
              </div>
              <div>
                <label htmlFor="bulk-remark" className="block text-xs font-semibold text-slate-800">
                  統一財務備註（選填）
                </label>
                <input
                  id="bulk-remark"
                  type="text"
                  disabled={uploading}
                  placeholder="例如：請於 3 日內核對並確認無誤。"
                  value={defaultRemark}
                  onChange={(e) => setDefaultRemark(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2] disabled:bg-slate-100"
                />
              </div>
            </div>
          </div>

          {/* Drag & Drop Multi-PDF Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!uploading) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`rounded-xl border border-dashed px-4 py-5 text-center transition-colors duration-150 ${
              isDragging
                ? 'border-[#0057C2] bg-[#EFF6FF]'
                : 'border-slate-300 bg-white hover:border-[#0057C2]'
            }`}
          >
            <Upload className={`mx-auto h-5 w-5 ${isDragging ? 'text-[#0057C2]' : 'text-slate-400'}`} />
            <p className="mt-1.5 text-sm font-semibold text-slate-900">
              拖放多份服務費單 PDF 至此，或{' '}
              <button
                type="button"
                disabled={uploading}
                onClick={() => multiFileInputRef.current?.click()}
                className="text-[#0057C2] underline underline-offset-2 hover:text-[#00449E] disabled:opacity-50 cursor-pointer"
              >
                一次選擇多個檔案
              </button>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {targetType === 'fleet'
                ? '檔名包含車隊編號、車隊簡稱或公司名稱時會自動配對（每份 PDF 上限 10 MB）'
                : '檔名包含案件編號、車牌號碼或司機姓名時會自動配對（每份 PDF 上限 10 MB）'}
            </p>
            <input
              ref={multiFileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              disabled={uploading}
              onChange={handleMultiFileChange}
              className="sr-only"
            />
          </div>

          {/* Row Table Toolbar */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                <span className="font-semibold text-[#0F2D59]">
                  待處理清單（<span className="font-mono tabular-nums">{summary.totalRows}</span> / {MAX_BATCH_ROWS}）
                </span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span>
                  就緒 <strong className="font-mono text-[#0057C2] tabular-nums">{summary.readyCount}</strong> 筆
                </span>
                {summary.successCount > 0 && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span>
                      已上傳 <strong className="font-mono text-[#15803D] tabular-nums">{summary.successCount}</strong> 筆
                    </span>
                  </>
                )}
                {summary.errorCount > 0 && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span>
                      失敗 <strong className="font-mono text-[#C2410C] tabular-nums">{summary.errorCount}</strong> 筆
                    </span>
                  </>
                )}
                {summary.totalAmount > 0 && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span>
                      合計 <strong className="font-mono text-slate-900 tabular-nums">HK$ {summary.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                    </span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {summary.successCount > 0 && !uploading && (
                  <button
                    type="button"
                    onClick={handleClearSuccessRows}
                    className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                  >
                    清除已成功列
                  </button>
                )}
                {rows.length > 1 && !uploading && (
                  confirmClearAll ? (
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="text-[#C2410C]">確定清空？</span>
                      <button
                        type="button"
                        onClick={handleClearAllRows}
                        className="rounded-md bg-[#C2410C] px-2 py-1 font-semibold text-white hover:bg-[#9A3412] cursor-pointer"
                      >
                        確定
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(false)}
                        className="rounded-md border border-slate-300 px-2 py-1 text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        取消
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(true)}
                      className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-600 hover:text-[#C2410C] whitespace-nowrap cursor-pointer"
                    >
                      清空全部
                    </button>
                  )
                )}
                <button
                  type="button"
                  disabled={uploading || rows.length >= MAX_BATCH_ROWS}
                  onClick={handleAddRow}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#0057C2] bg-[#EFF6FF] px-3 text-xs font-semibold text-[#0057C2] hover:bg-[#DBEAFE] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  新增一列
                </button>
              </div>
            </div>

            {/* Editable Table */}
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-slate-500">
                  <tr>
                    <th className="w-10 px-3 py-2.5 text-center">#</th>
                    <th className="w-[240px] px-3 py-2.5">
                      {targetType === 'fleet' ? '選擇車隊 *' : '選擇司機 *'}
                    </th>
                    <th className="w-[130px] px-3 py-2.5 text-right">金額 (HK$)</th>
                    <th className="px-3 py-2.5">PDF 檔案 *</th>
                    <th className="w-[116px] px-3 py-2.5">個別覆寫</th>
                    <th className="w-[120px] px-3 py-2.5">狀態</th>
                    <th className="w-[72px] px-3 py-2.5 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row, idx) => {
                    const validationError =
                      row.rowStatus === 'success'
                        ? null
                        : getRowValidationError(row, defaultPeriodTitle, targetType);
                    const hasOverride =
                      Boolean(row.customPeriodTitle.trim()) || Boolean(row.customRemark.trim());
                    const rowDisabled = uploading || row.rowStatus === 'success';
                    const fileInputId = `bulk-row-file-${row.rowId}`;

                    return (
                      <RowGroup
                        key={row.rowId}
                        index={idx}
                        row={row}
                        targetType={targetType}
                        applications={eligibleDrivers}
                        fleets={fleets}
                        defaultPeriodTitle={defaultPeriodTitle}
                        defaultRemark={defaultRemark}
                        validationError={validationError}
                        hasOverride={hasOverride}
                        rowDisabled={rowDisabled}
                        fileInputId={fileInputId}
                        onUpdate={(patch) => updateRow(row.rowId, patch)}
                        onPickFile={(e) => handlePickRowFile(row, e)}
                        onDuplicate={() => handleDuplicateRow(row)}
                        onRemove={() => handleRemoveRow(row.rowId)}
                        canAddMore={rows.length < MAX_BATCH_ROWS}
                      />
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Footer Progress & Action Bar */}
        <div className="border-t border-slate-200 bg-[#F8FAFC] px-5 py-3.5 sm:px-6">
          {uploadProgress && (
            <div className="mb-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#0F2D59]">
                  {uploading ? '正在逐筆上傳服務費單…' : '本輪上傳處理完成'}
                </span>
                <span className="font-mono text-slate-600 tabular-nums">
                  {uploadProgress.done} / {uploadProgress.total}（{progressPct}%）
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full bg-[#0057C2] transition-transform duration-200 origin-left"
                  style={{ transform: `scaleX(${progressPct / 100})` }}
                />
              </div>
            </div>
          )}

          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-slate-500">
              {confirmClose ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[#C2410C]">尚有未上傳或未完成資料，確定關閉視窗？</span>
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-md bg-[#C2410C] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#9A3412] cursor-pointer"
                  >
                    確定關閉
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClose(false)}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    繼續編輯
                  </button>
                </div>
              ) : summary.incompleteCount > 0 ? (
                <span>
                  另有 <span className="font-mono font-semibold text-slate-700 tabular-nums">{summary.incompleteCount}</span> 筆資料尚未補齊，送出時會自動略過
                </span>
              ) : (
                <span>所有待上傳單據皆已就緒，可開始逐筆發佈</span>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={uploading}
                onClick={handleRequestClose}
                className="h-10 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {summary.successCount > 0 && summary.incompleteCount === 0 && summary.errorCount === 0
                  ? '完成並關閉'
                  : '取消'}
              </button>

              {summary.errorCount > 0 && (
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => void handleUploadBatch(true)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#EA580C] bg-[#FFF7ED] px-4 text-xs font-semibold text-[#C2410C] hover:bg-[#FFEDD5] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  重試失敗項目（{summary.errorCount}）
                </button>
              )}

              <button
                type="button"
                disabled={uploading || summary.readyCount === 0}
                onClick={() => void handleUploadBatch(false)}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0057C2] px-5 text-xs font-semibold text-white hover:bg-[#00449E] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                {uploading
                  ? '上傳中…'
                  : `上傳全部就緒單據（${summary.readyCount} 筆）`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface RowGroupProps {
  index: number;
  row: DraftStatementRow;
  targetType: StatementTargetType;
  applications: DriverApplication[];
  fleets: FleetApplication[];
  defaultPeriodTitle: string;
  defaultRemark: string;
  validationError: string | null;
  hasOverride: boolean;
  rowDisabled: boolean;
  fileInputId: string;
  canAddMore: boolean;
  onUpdate: (patch: Partial<DraftStatementRow>) => void;
  onPickFile: (e: ChangeEvent<HTMLInputElement>) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}

function RowGroup({
  index,
  row,
  targetType,
  applications,
  fleets,
  defaultPeriodTitle,
  defaultRemark,
  validationError,
  hasOverride,
  rowDisabled,
  fileInputId,
  canAddMore,
  onUpdate,
  onPickFile,
  onDuplicate,
  onRemove,
}: RowGroupProps) {
  return (
    <>
      <tr
        className={
          row.rowStatus === 'success'
            ? 'bg-[#F0FDF4]/60'
            : row.rowStatus === 'error'
              ? 'bg-[#FFF7ED]/70'
              : row.rowStatus === 'uploading'
                ? 'bg-[#EFF6FF]/60'
                : 'hover:bg-slate-50/70'
        }
      >
        <td className="px-3 py-2.5 text-center font-mono text-xs text-slate-400 tabular-nums align-top">
          {index + 1}
        </td>

        <td className="px-3 py-2.5 align-top">
          <select
            aria-label={`第 ${index + 1} 列選擇${targetType === 'fleet' ? '車隊' : '司機'}`}
            disabled={rowDisabled}
            value={row.targetId}
            onChange={(e) =>
              onUpdate({
                targetId: e.target.value,
                matchHint: '',
                matchWarning: false,
              })
            }
            className={`h-9 w-full rounded-lg border bg-white px-2.5 text-xs text-slate-900 focus:border-[#0057C2] disabled:bg-slate-100 ${
              !row.targetId && row.file ? 'border-[#EA580C]' : 'border-slate-300'
            }`}
          >
            <option value="">
              {targetType === 'fleet' ? '請選擇車隊…' : '請選擇司機…'}
            </option>
            {targetType === 'fleet'
              ? fleets.map((fl) => (
                  <option key={fl.id} value={fl.id}>
                    {fl.shortName} · {fl.companyName}（{fl.id}）
                    {fl.fleetAccount ? '' : ' [未開通登入]'}
                  </option>
                ))
              : applications.map((app) => (
                  <option key={app.id} value={app.id}>
                    {app.driverName} · {app.licensePlate}（{app.id}）
                    {app.driverAccount ? '' : ' [未開通登入]'}
                  </option>
                ))}
          </select>
          {row.matchHint && (
            <p
              className={`mt-1 text-[11px] ${
                row.matchWarning ? 'text-[#C2410C]' : 'text-[#15803D]'
              }`}
            >
              {row.matchHint}
            </p>
          )}
        </td>

        <td className="px-3 py-2.5 align-top">
          <input
            type="text"
            inputMode="decimal"
            aria-label={`第 ${index + 1} 列金額`}
            disabled={rowDisabled}
            placeholder="選填"
            value={row.amount}
            onChange={(e) => onUpdate({ amount: e.target.value })}
            className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-right font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#0057C2] disabled:bg-slate-100 tabular-nums"
          />
        </td>

        <td className="px-3 py-2.5 align-top">
          <div className="flex items-center gap-2">
            <label
              htmlFor={fileInputId}
              className={`inline-flex h-9 max-w-[230px] flex-1 items-center gap-1.5 rounded-lg border px-2.5 text-xs transition-colors ${
                rowDisabled
                  ? 'cursor-default border-slate-200 bg-slate-100 text-slate-500'
                  : 'cursor-pointer border-slate-300 bg-white text-slate-800 hover:border-[#0057C2]'
              }`}
            >
              <FileText className="h-3.5 w-3.5 shrink-0 text-[#0057C2]" />
              <span className="truncate font-medium">
                {row.file ? row.file.name : '選擇 PDF 檔案…'}
              </span>
            </label>
            <input
              id={fileInputId}
              type="file"
              accept="application/pdf,.pdf"
              disabled={rowDisabled}
              onChange={onPickFile}
              className="sr-only"
            />
            {row.file && (
              <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                {formatBytes(row.file.size)}
              </span>
            )}
          </div>
        </td>

        <td className="px-3 py-2.5 align-top">
          {row.rowStatus === 'success' ? (
            <span className="text-[11px] text-slate-400">
              {hasOverride ? '已使用覆寫' : '沿用預設'}
            </span>
          ) : (
            <button
              type="button"
              disabled={rowDisabled}
              onClick={() => onUpdate({ showOverride: !row.showOverride })}
              className={`inline-flex h-9 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                hasOverride
                  ? 'border-[#0057C2] bg-[#EFF6FF] text-[#0057C2]'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {hasOverride ? '已覆寫' : '預設'}
              {row.showOverride ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </td>

        <td className="px-3 py-2.5 align-top">
          {row.rowStatus === 'success' ? (
            <div className="text-[11px] font-semibold text-[#15803D]">
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                已上傳
              </span>
              {row.createdId && (
                <p className="mt-0.5 font-mono text-[10px] font-normal text-slate-500 tabular-nums">
                  {row.createdId}
                </p>
              )}
            </div>
          ) : row.rowStatus === 'uploading' ? (
            <span className="text-[11px] font-semibold text-[#0057C2]">上傳中…</span>
          ) : row.rowStatus === 'error' ? (
            <div className="text-[11px] font-semibold text-[#C2410C]">
              <span>失敗</span>
              {row.errorMessage && (
                <p className="mt-0.5 font-normal leading-snug text-[#9A3412]">{row.errorMessage}</p>
              )}
            </div>
          ) : validationError ? (
            <span className="text-[11px] text-slate-500">{validationError}</span>
          ) : (
            <span className="text-[11px] font-semibold text-[#0057C2]">已就緒</span>
          )}
        </td>

        <td className="px-3 py-2.5 text-right align-top">
          {row.rowStatus !== 'success' && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                title="複製此列（不含 PDF）"
                aria-label={`複製第 ${index + 1} 列`}
                disabled={rowDisabled || !canAddMore}
                onClick={onDuplicate}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="移除此列"
                aria-label={`移除第 ${index + 1} 列`}
                disabled={rowDisabled}
                onClick={onRemove}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-[#FFF7ED] hover:text-[#C2410C] disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </td>
      </tr>

      {row.showOverride && row.rowStatus !== 'success' && (
        <tr className="bg-[#F8FAFC]">
          <td />
          <td colSpan={6} className="px-3 py-3">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">
                  個別期數 / 標題（留空沿用統一預設）
                </label>
                <input
                  type="text"
                  disabled={rowDisabled}
                  placeholder={defaultPeriodTitle.trim() || '例如：2026年12月 補發單'}
                  value={row.customPeriodTitle}
                  onChange={(e) => onUpdate({ customPeriodTitle: e.target.value })}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">
                  個別財務備註（留空沿用統一預設）
                </label>
                <input
                  type="text"
                  disabled={rowDisabled}
                  placeholder={defaultRemark.trim() || '例如：已包含額外隧道費津貼'}
                  value={row.customRemark}
                  onChange={(e) => onUpdate({ customRemark: e.target.value })}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
                />
              </div>
              <button
                type="button"
                disabled={rowDisabled || !hasOverride}
                onClick={() => onUpdate({ customPeriodTitle: '', customRemark: '' })}
                className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                還原預設
              </button>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
