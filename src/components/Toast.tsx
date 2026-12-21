import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'error' | 'info';
}

interface ToastProps {
  toast: ToastMessage | null;
}

export default function Toast({ toast }: ToastProps) {
  if (!toast) return null;

  const toneStyles = {
    success: 'border-emerald-200 bg-[#0F2D59] text-white',
    error: 'border-orange-300 bg-[#9A3412] text-white',
    info: 'border-slate-700 bg-slate-900 text-white',
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 bottom-5 z-50 flex justify-center px-4 pointer-events-none"
    >
      <div
        className={`animate-subtle-rise inline-flex max-w-md items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg pointer-events-auto ${toneStyles[toast.tone]}`}
      >
        {toast.tone === 'success' && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />}
        {toast.tone === 'error' && <AlertCircle className="h-4 w-4 shrink-0 text-orange-200" />}
        {toast.tone === 'info' && <Info className="h-4 w-4 shrink-0 text-sky-300" />}
        <span>{toast.text}</span>
      </div>
    </div>
  );
}
