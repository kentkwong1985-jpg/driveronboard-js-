import { useCallback, useEffect, useRef, useState } from 'react';
import AdminConsole from './components/AdminConsole';
import DriverWizard from './components/DriverWizard';
import GuideView from './components/GuideView';
import StatusTracker from './components/StatusTracker';
import Toast, { ToastMessage } from './components/Toast';
import TopBar from './components/TopBar';
import {
  createSeedApplications,
  loadApplications,
  loadThirdAppConfig,
  saveApplications,
  saveThirdAppConfig,
} from './lib/storage';
import {
  AppView,
  COMPANY_LOGO_SRC,
  COMPANY_NAME,
  DriverApplication,
  ThirdAppConfig,
} from './types/onboarding';

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('onboard');
  const [applications, setApplications] = useState<DriverApplication[]>(() => loadApplications());
  const [thirdAppConfig, setThirdAppConfig] = useState<ThirdAppConfig>(() => loadThirdAppConfig());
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

  const persistApplications = useCallback(
    (next: DriverApplication[]): boolean => {
      const result = saveApplications(next);
      if (!result.ok) {
        notify(result.error || '儲存失敗，請檢查瀏覽器暫存空間。', 'error');
        return false;
      }
      setApplications(next);
      return true;
    },
    [notify]
  );

  const handleSubmitApplication = useCallback(
    (newApp: DriverApplication): boolean => {
      return persistApplications([newApp, ...applications]);
    },
    [applications, persistApplications]
  );

  const handleUpdateApplication = useCallback(
    (updated: DriverApplication) => {
      const next = applications.map((item) => (item.id === updated.id ? updated : item));
      persistApplications(next);
    },
    [applications, persistApplications]
  );

  const handleDeleteApplication = useCallback(
    (id: string) => {
      const next = applications.filter((item) => item.id !== id);
      persistApplications(next);
    },
    [applications, persistApplications]
  );

  const handleResetDemoData = useCallback(() => {
    const seeded = createSeedApplications();
    persistApplications(seeded);
  }, [persistApplications]);

  const handleSaveThirdAppConfig = useCallback((config: ThirdAppConfig) => {
    setThirdAppConfig(config);
    saveThirdAppConfig(config);
  }, []);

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
            existingApplications={applications}
            thirdAppConfig={thirdAppConfig}
            onSubmitApplication={handleSubmitApplication}
            onGoToStatus={handleGoToStatus}
            onNotify={notify}
          />
        )}

        {activeView === 'status' && (
          <StatusTracker
            applications={applications}
            thirdAppConfig={thirdAppConfig}
            initialQuery={statusQuery}
            onStartOnboarding={handleStartOnboarding}
            onNotify={notify}
          />
        )}

        {activeView === 'guide' && (
          <GuideView
            thirdAppConfig={thirdAppConfig}
            onStartOnboarding={handleStartOnboarding}
            onNotify={notify}
          />
        )}

        {activeView === 'admin' && (
          <AdminConsole
            applications={applications}
            thirdAppConfig={thirdAppConfig}
            adminToken={adminToken}
            onSetAdminToken={setAdminToken}
            onUpdateApplication={handleUpdateApplication}
            onDeleteApplication={handleDeleteApplication}
            onResetDemoData={handleResetDemoData}
            onSaveThirdAppConfig={handleSaveThirdAppConfig}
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
