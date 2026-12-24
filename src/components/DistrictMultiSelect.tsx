import { Check, X } from 'lucide-react';
import { HK_DISTRICT_GROUPS } from '../types/onboarding';

interface DistrictMultiSelectProps {
  selected: string[];
  onChange: (next: string[]) => void;
  compact?: boolean;
  emptyHint?: string;
  disabled?: boolean;
}

export default function DistrictMultiSelect({
  selected,
  onChange,
  compact = false,
  emptyHint = '未選擇（選填）',
  disabled = false,
}: DistrictMultiSelectProps) {
  const selectedSet = new Set(selected);

  const toggleDistrict = (district: string) => {
    if (disabled) return;
    if (selectedSet.has(district)) {
      onChange(selected.filter((item) => item !== district));
    } else {
      onChange([...selected, district]);
    }
  };

  const toggleRegion = (districts: readonly string[]) => {
    if (disabled) return;
    const allSelected = districts.every((d) => selectedSet.has(d));
    if (allSelected) {
      const removeSet = new Set(districts);
      onChange(selected.filter((d) => !removeSet.has(d)));
    } else {
      const next = [...selected];
      for (const d of districts) {
        if (!selectedSet.has(d)) next.push(d);
      }
      onChange(next);
    }
  };

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      {/* Summary bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-slate-600">
          {selected.length > 0 ? (
            <>
              已選 <strong className="font-mono text-[#0057C2] tabular-nums">{selected.length}</strong> 區：
              <span className="ml-1 text-slate-800">{selected.join('、')}</span>
            </>
          ) : (
            <span className="text-slate-400">{emptyHint}</span>
          )}
        </span>
        {selected.length > 0 && !disabled && (
          <button
            type="button"
            onClick={() => onChange([])}
            className="inline-flex shrink-0 items-center gap-0.5 font-medium text-slate-500 hover:text-[#C2410C] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            清除全部
          </button>
        )}
      </div>

      {/* Grouped toggles */}
      <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
        {HK_DISTRICT_GROUPS.map((group) => {
          const allSelected = group.districts.every((d) => selectedSet.has(d));
          const regionCount = group.districts.filter((d) => selectedSet.has(d)).length;
          return (
            <div
              key={group.region}
              className={`rounded-xl border border-slate-200 bg-[#F8FAFC] ${
                compact ? 'p-2.5' : 'p-3.5'
              }`}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0F2D59]">
                  {group.region}
                  {regionCount > 0 && (
                    <span className="ml-1.5 font-mono font-semibold text-[#0057C2] tabular-nums">
                      ({regionCount}/{group.districts.length})
                    </span>
                  )}
                </span>
                {!disabled && (
                  <button
                    type="button"
                    onClick={() => toggleRegion(group.districts)}
                    className="text-[11px] font-medium text-[#0057C2] hover:underline cursor-pointer"
                  >
                    {allSelected ? `取消${group.region}` : `全選${group.region}`}
                  </button>
                )}
              </div>

              <div className={`flex flex-wrap ${compact ? 'gap-1.5' : 'gap-2'}`}>
                {group.districts.map((district) => {
                  const active = selectedSet.has(district);
                  return (
                    <button
                      key={district}
                      type="button"
                      disabled={disabled}
                      aria-pressed={active}
                      onClick={() => toggleDistrict(district)}
                      className={`inline-flex items-center gap-1 rounded-lg border font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${
                        compact ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-xs sm:text-sm'
                      } ${
                        active
                          ? 'border-[#0057C2] bg-[#EFF6FF] text-[#0057C2] font-semibold'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {active && <Check className={compact ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0'} />}
                      <span>{district}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
