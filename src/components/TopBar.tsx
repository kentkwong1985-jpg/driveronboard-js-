import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import { AppView, COMPANY_LOGO_SRC, COMPANY_NAME } from '../types/onboarding';

interface TopBarProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  onStartOnboarding: () => void;
}

const NAV_ITEMS: { id: AppView; label: string }[] = [
  { id: 'onboard', label: '入職／入駐' },
  { id: 'status', label: '進度查詢' },
  { id: 'driver', label: '登入專區' },
  { id: 'guide', label: '教學指引' },
  { id: 'admin', label: '專員後台' },
];

export default function TopBar({ activeView, onNavigate, onStartOnboarding }: TopBarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNav = (view: AppView) => {
    setMobileMenuOpen(false);
    onNavigate(view);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Brand mark */}
        <button
          type="button"
          onClick={() => handleNav('onboard')}
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left transition-opacity hover:opacity-85 cursor-pointer"
        >
          <img
            src={COMPANY_LOGO_SRC}
            alt={COMPANY_NAME}
            referrerPolicy="no-referrer"
            className="h-9 w-9 rounded-lg border border-slate-200 bg-white object-contain p-0.5 shrink-0"
          />
          <span className="text-[17px] font-bold tracking-tight text-[#0F2D59] whitespace-nowrap shrink-0">
            {COMPANY_NAME}
          </span>
        </button>

        {/* Zone 2: Clean single-line text links */}
        <nav
          aria-label="主導覽"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`relative py-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active ? 'text-[#0057C2] font-semibold' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#0057C2]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onStartOnboarding();
            }}
            className="hidden sm:inline-flex h-10 items-center justify-center rounded-lg bg-[#0057C2] px-4 text-sm font-medium text-white transition-colors hover:bg-[#00449E] whitespace-nowrap shrink-0 cursor-pointer"
          >
            開始登記
          </button>

          <button
            type="button"
            aria-label={mobileMenuOpen ? '關閉選單' : '開啟選單'}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 md:hidden cursor-pointer"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile collapsible navigation drawer */}
      {mobileMenuOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-3 md:hidden animate-subtle-rise">
          <nav className="flex flex-col gap-1" aria-label="行動裝置導覽">
            {NAV_ITEMS.map((item) => {
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  className={`flex h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#EFF6FF] text-[#0057C2] font-semibold'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onStartOnboarding();
              }}
              className="mt-2 flex h-11 w-full items-center justify-center rounded-lg bg-[#0057C2] text-sm font-medium text-white hover:bg-[#00449E] cursor-pointer"
            >
              開始登記
            </button>
          </nav>
        </div>
      )}
    </header>
  );
}
