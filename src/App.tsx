import { useCallback, useEffect, useRef, useState } from 'react';
import AdminConsole from './components/AdminConsole';
import DriverWizard from './components/DriverWizard';
import GuideView from './components/GuideView';
import StatusTracker from './components/StatusTracker';
import Toast, { ToastMessage } from './components/Toast';
import TopBar from './components/TopBar';
import { DEFAULT_SECOND_APP_CONFIG, DEFAULT_THIRD_APP_CONFIG } from './lib/storage';
import {
  AppView,
  COMPANY_LOGO_SRC,
  COMPANY_NAME,
  DriverApplication,
  SecondAppConfig,
  ThirdAppConfig,
  VehicleType,
} from './types/onboarding';

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('onboard');
  const [secondAppConfig, setSecondAppConfig] = useState<SecondAppConfig>(DEFAULT_SECOND_APP_CONFIG);
  const [thirdAppConfig, setThirdAppConfig] = useState<ThirdAppConfig>(DEFAULT_THIRD_APP_CONFIG);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [statusQuery, setStatusQuery] = useState('');
  const [wizardKey, setWizardKey] = useState(0);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((text: string, tone: 'success' | 'error' | 'info' = 'info') => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: Date.now(), text, tone });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Load latest App 2 & App 3 config from server so every device stays in sync
  useEffect(() => {
    let active = true;
    fetch('/api/config/apps')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { secondAppConfig?: SecondAppConfig; thirdAppConfig?: ThirdAppConfig } | null) => {
        if (!active || !data) return;
        if (data.secondAppConfig) setSecondAppConfig(data.secondAppConfig);
        if (data.thirdAppConfig) setThirdAppConfig(data.thirdAppConfig);
      })
      .catch(() => {
        // keep default config on transient error
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmitApplication = useCallback(
    async (payload: {
      driverName: string;
      phone: string;
      licensePlate: string;
      fleetName: string;
      vehicleType: VehicleType;
      emailOrPhoneConfirmed: boolean;
      pddUid: string;
      hkzmAppDownloadedConfirmed: boolean;
      thirdAppConfirmed: boolean;
    }): Promise<DriverApplication | null> => {
      try {
        const res = await fetch('/api/applications', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as {
          application?: DriverApplication;
          error?: string;
        };
        if (!res.ok || !data.application) {
          notify(data.error || '送出登記失敗，請檢查欄位後再試。', 'error');
          return null;
        }
        return data.application;
      } catch {
        notify('無法連線至伺服器，請確認網路後再試一次。', 'error');
        return null;
      }
    },
    [notify]
  );

  const handleNavigate = (view: AppView) => {
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStartOnboarding = () => {
    setActiveView('onboard');
    setWizardKey((k) => k + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoToStatus = (query: string) => {
    setStatusQuery(query);
    setActiveView('status');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-[#0F172A]">
      <TopBar
        activeView={activeView}
        onNavigate={handleNavigate}
        onStartOnboarding={handleStartOnboarding}
      />

      <main className="flex-1">
        {activeView === 'onboard' && (
          <DriverWizard
            key={wizardKey}
            secondAppConfig={secondAppConfig}
            thirdAppConfig={thirdAppConfig}
            onSubmitApplication={handleSubmitApplication}
            onGoToStatus={handleGoToStatus}
            onNotify={notify}
          />
        )}

        {activeView === 'status' && (
          <StatusTracker
            secondAppConfig={secondAppConfig}
            thirdAppConfig={thirdAppConfig}
            initialQuery={statusQuery}
            onStartOnboarding={handleStartOnboarding}
            onNotify={notify}
          />
        )}

        {activeView === 'guide' && (
          <GuideView
            secondAppConfig={secondAppConfig}
            thirdAppConfig={thirdAppConfig}
            onStartOnboarding={handleStartOnboarding}
            onNotify={notify}
          />
        )}

        {activeView === 'admin' && (
          <AdminConsole
            secondAppConfig={secondAppConfig}
            thirdAppConfig={thirdAppConfig}
            adminToken={adminToken}
            onSetAdminToken={setAdminToken}
            onSecondAppConfigUpdated={setSecondAppConfig}
            onThirdAppConfigUpdated={setThirdAppConfig}
            onNotify={notify}
          />
        )}
      </main>

      <footer className="mt-16 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <img
              src={COMPANY_LOGO_SRC}
              alt={COMPANY_NAME}
              referrerPolicy="no-referrer"
              className="h-6 w-6 rounded border border-slate-200 object-contain"
            />
            <span className="font-semibold text-[#0F2D59]">{COMPANY_NAME}</span>
            <span aria-hidden="true">·</span>
            <span>配送司機入職平台</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <button
              type="button"
              onClick={() => handleNavigate('guide')}
              className="hover:text-slate-900 cursor-pointer"
            >
              教學指引
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('status')}
              className="hover:text-slate-900 cursor-pointer"
            >
              進度查詢
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('admin')}
              className="hover:text-slate-900 cursor-pointer"
            >
              專員後台
            </button>
          </div>
        </div>
      </footer>

      <Toast toast={toast} />
    </div>
  );
}
