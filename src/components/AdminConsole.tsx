import {
  Building2,
  ClipboardCopy,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  IdCard,
  KeyRound,
  LogOut,
  Mail,
  MapPin,
  Pencil,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Trash2,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  buildAccountReadyMessage,
  copyToClipboard,
  exportApplicationsCsv,
  exportApplicationsExcel,
  formatDateTime,
} from '../lib/storage';
import {
  AFFILIATION_LABELS,
  ApplicationStatus,
  COMPANY_NAME,
  DriverAccountSummary,
  DriverApplication,
  EmailNotificationConfig,
  FleetApplication,
  inferAffiliationType,
  SecondAppConfig,
  SETTLEMENT_LABELS,
  STATUS_LABELS,
  STATUS_ORDER,
  ThirdAppConfig,
  UpdateDriverProfilePayload,
  VEHICLE_TYPES,
  VehicleType,
} from '../types/onboarding';
import AdminAuthGate from './AdminAuthGate';
import AdminFleetsTab from './AdminFleetsTab';
import DistrictMultiSelect from './DistrictMultiSelect';
import DriverAccountCard from './DriverAccountCard';
import EditDriverProfileModal from './EditDriverProfileModal';
import FinanceStatementsTab from './FinanceStatementsTab';

interface AdminConsoleProps {
  secondAppConfig: SecondAppConfig;
  thirdAppConfig: ThirdAppConfig;
  adminToken: string | null;
  onSetAdminToken: (token: string | null) => void;
  onSecondAppConfigUpdated: (config: SecondAppConfig) => void;
  onThirdAppConfigUpdated: (config: ThirdAppConfig) => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

type AdminTab = 'applications' | 'fleets' | 'finance' | 'app_configs' | 'notifications' | 'security';
type StatusFilter = 'all' | ApplicationStatus;
type VehicleFilter = 'all' | VehicleType;

export default function AdminConsole({
  secondAppConfig,
  thirdAppConfig,
  adminToken,
  onSetAdminToken,
  onSecondAppConfigUpdated,
  onThirdAppConfigUpdated,
  onNotify,
}: AdminConsoleProps) {
  const [authStatus, setAuthStatus] = useState<{
    loading: boolean;
    configured: boolean;
    source: 'env' | 'claimed' | 'none';
  }>({ loading: true, configured: true, source: 'none' });

  const [applications, setApplications] = useState<DriverApplication[]>([]);
  const [fleets, setFleets] = useState<FleetApplication[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);
  const [savingCase, setSavingCase] = useState(false);
  const [savingApp2, setSavingApp2] = useState(false);
  const [savingApp3, setSavingApp3] = useState(false);

  const [adminTab, setAdminTab] = useState<AdminTab>('applications');
  const [pendingFeedbackCount, setPendingFeedbackCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [vehicleFilter, setVehicleFilter] = useState<VehicleFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const selectedApp = useMemo(
    () => applications.find((a) => a.id === selectedId) ?? null,
    [applications, selectedId]
  );

  const [draftStatus, setDraftStatus] = useState<ApplicationStatus>('pending_review');
  const [draftHkzmAccount, setDraftHkzmAccount] = useState('');
  const [draftHkzmPassword, setDraftHkzmPassword] = useState('');
  const [draftThirdAccount, setDraftThirdAccount] = useState('');
  const [draftThirdPassword, setDraftThirdPassword] = useState('');
  const [draftNote, setDraftNote] = useState('');
  const [draftAssignedDistricts, setDraftAssignedDistricts] = useState<string[]>([]);

  const [app2Draft, setApp2Draft] = useState<SecondAppConfig>(secondAppConfig);
  const [app3Draft, setApp3Draft] = useState<ThirdAppConfig>(thirdAppConfig);

  const [emailEnabledDraft, setEmailEnabledDraft] = useState(false);
  const [emailRecipientsText, setEmailRecipientsText] = useState('');
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [smtpFromAddress, setSmtpFromAddress] = useState('');
  const [loadingEmailCfg, setLoadingEmailCfg] = useState(false);
  const [savingEmailCfg, setSavingEmailCfg] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  const [idPhotoUrl, setIdPhotoUrl] = useState<string | null>(null);
  const [loadingIdPhoto, setLoadingIdPhoto] = useState(false);
  const [idPhotoError, setIdPhotoError] = useState('');

  const [bankCardPhotoUrl, setBankCardPhotoUrl] = useState<string | null>(null);
  const [loadingBankCardPhoto, setLoadingBankCardPhoto] = useState(false);
  const [bankCardPhotoError, setBankCardPhotoError] = useState('');

  const [photoVersion, setPhotoVersion] = useState(0);
  const [zoomedPhoto, setZoomedPhoto] = useState<{ src: string; title: string } | null>(null);
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  const fetchAuthStatus = useCallback(async () => {
    setAuthStatus((prev) => ({ ...prev, loading: true }));
    try {
      const res = await fetch('/api/admin/status', {
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
      });
      const data = (await res.json()) as {
        configured: boolean;
        source: 'env' | 'claimed' | 'none';
        authenticated: boolean;
      };
      setAuthStatus({
        loading: false,
        configured: data.configured,
        source: data.source,
      });
      if (adminToken && !data.authenticated) {
        onSetAdminToken(null);
      }
    } catch {
      setAuthStatus({ loading: false, configured: true, source: 'none' });
    }
  }, [adminToken, onSetAdminToken]);

  const loadServerApplications = useCallback(
    async (token: string) => {
      setLoadingApps(true);
      try {
        const res = await fetch('/api/admin/applications', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const payload = (await res.json()) as {
          applications?: DriverApplication[];
          error?: string;
        };
        if (res.status === 401) {
          onSetAdminToken(null);
          onNotify('登入已過期，請重新輸入專員密碼。', 'info');
          return;
        }
        if (!res.ok) {
          onNotify(payload.error || '讀取案件列表失敗。', 'error');
          return;
        }
        const list = payload.applications ?? [];
        setApplications(list);
        setSelectedId((prev) => {
          if (prev && list.some((a) => a.id === prev)) return prev;
          return list[0]?.id ?? null;
        });
      } catch {
        onNotify('無法連線至伺服器讀取案件。', 'error');
      } finally {
        setLoadingApps(false);
      }
    },
    [onNotify, onSetAdminToken]
  );

  const loadEmailNotificationConfig = useCallback(
    async (token: string) => {
      setLoadingEmailCfg(true);
      try {
        const res = await fetch('/api/admin/config/email-notifications', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          onSetAdminToken(null);
          return;
        }
        const payload = (await res.json()) as {
          emailNotificationConfig?: EmailNotificationConfig;
          smtpConfigured?: boolean;
          fromAddress?: string;
        };
        if (res.ok && payload.emailNotificationConfig) {
          setEmailEnabledDraft(payload.emailNotificationConfig.enabled);
          setEmailRecipientsText(payload.emailNotificationConfig.recipients.join('\n'));
          setSmtpConfigured(Boolean(payload.smtpConfigured));
          setSmtpFromAddress(payload.fromAddress || '');
        }
      } catch {
        // leave current draft intact on transient error
      } finally {
        setLoadingEmailCfg(false);
      }
    },
    [onSetAdminToken]
  );

  useEffect(() => {
    void fetchAuthStatus();
  }, [fetchAuthStatus]);

  const handleSessionExpired = useCallback(() => {
    onSetAdminToken(null);
    onNotify('登入已過期，請重新輸入專員密碼。', 'info');
  }, [onNotify, onSetAdminToken]);

  const handleDriverAccountUpdated = useCallback(
    (applicationId: string, account: DriverAccountSummary) => {
      setApplications((prev) =>
        prev.map((app) =>
          app.id === applicationId ? { ...app, driverAccount: account } : app
        )
      );
    },
    []
  );

  useEffect(() => {
    if (adminToken) {
      void loadServerApplications(adminToken);
      void loadEmailNotificationConfig(adminToken);
      // Pre-fetch pending feedback count for the Finance tab indicator
      fetch('/api/admin/statements', {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { statements?: { status: string }[] } | null) => {
          if (!data?.statements) return;
          setPendingFeedbackCount(
            data.statements.filter((s) => s.status === 'feedback_submitted').length
          );
        })
        .catch(() => {
          // ignore transient count error
        });
      // Pre-fetch fleets for Finance tab and pending indicator
      fetch('/api/admin/fleets', {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { fleets?: FleetApplication[] } | null) => {
          if (data?.fleets) setFleets(data.fleets);
        })
        .catch(() => {
          // ignore transient count error
        });
    } else {
      setApplications([]);
      setFleets([]);
      setSelectedId(null);
      setPendingFeedbackCount(0);
    }
  }, [adminToken, loadServerApplications, loadEmailNotificationConfig]);

  const pendingFleetCount = useMemo(
    () => fleets.filter((f) => f.status === 'pending_review').length,
    [fleets]
  );

  useEffect(() => {
    setApp2Draft(secondAppConfig);
  }, [secondAppConfig]);

  useEffect(() => {
    setApp3Draft(thirdAppConfig);
  }, [thirdAppConfig]);

  useEffect(() => {
    if (selectedApp) {
      setDraftStatus(selectedApp.status);
      setDraftHkzmAccount(selectedApp.hkzmAccount);
      setDraftHkzmPassword(selectedApp.hkzmTempPassword);
      setDraftThirdAccount(selectedApp.thirdAppAccount);
      setDraftThirdPassword(selectedApp.thirdAppTempPassword);
      setDraftNote(selectedApp.specialistNote);
      setDraftAssignedDistricts(selectedApp.assignedDistricts ?? []);
      setConfirmDeleteId(null);
    }
  }, [selectedApp]);

  useEffect(() => {
    setZoomedPhoto(null);
    setIdPhotoError('');
    if (!selectedApp || !selectedApp.hasIdPhoto || !adminToken) {
      setIdPhotoUrl(null);
      setLoadingIdPhoto(false);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    setLoadingIdPhoto(true);
    setIdPhotoUrl(null);

    fetch(`/api/admin/applications/${encodeURIComponent(selectedApp.id)}/id-photo`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
      .then(async (res) => {
        if (res.status === 401) {
          onSetAdminToken(null);
          throw new Error('登入已過期，請重新登入。');
        }
        if (!res.ok) {
          throw new Error('無法讀取身份證相片。');
        }
        return res.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setIdPhotoUrl(objectUrl);
      })
      .catch((err) => {
        if (cancelled) return;
        setIdPhotoError(err instanceof Error ? err.message : '無法讀取身份證相片。');
      })
      .finally(() => {
        if (!cancelled) setLoadingIdPhoto(false);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selectedApp?.id, selectedApp?.hasIdPhoto, photoVersion, adminToken, onSetAdminToken]);

  useEffect(() => {
    setBankCardPhotoError('');
    if (
      !selectedApp ||
      !selectedApp.hasBankCardPhoto ||
      selectedApp.settlementMethod !== 'bank_transfer' ||
      !adminToken
    ) {
      setBankCardPhotoUrl(null);
      setLoadingBankCardPhoto(false);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    setLoadingBankCardPhoto(true);
    setBankCardPhotoUrl(null);

    fetch(`/api/admin/applications/${encodeURIComponent(selectedApp.id)}/bank-card-photo`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
      .then(async (res) => {
        if (res.status === 401) {
          onSetAdminToken(null);
          throw new Error('登入已過期，請重新登入。');
        }
        if (!res.ok) {
          throw new Error('無法讀取銀行咭相片。');
        }
        return res.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setBankCardPhotoUrl(objectUrl);
      })
      .catch((err) => {
        if (cancelled) return;
        setBankCardPhotoError(err instanceof Error ? err.message : '無法讀取銀行咭相片。');
      })
      .finally(() => {
        if (!cancelled) setLoadingBankCardPhoto(false);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [
    selectedApp?.id,
    selectedApp?.hasBankCardPhoto,
    selectedApp?.settlementMethod,
    photoVersion,
    adminToken,
    onSetAdminToken,
  ]);

  const metrics = useMemo(() => {
    return {
      total: applications.length,
      pendingReview: applications.filter((a) => a.status === 'pending_review').length,
      uidIssues: applications.filter((a) => a.status === 'uid_issue').length,
      readyToProvision: applications.filter((a) => a.status === 'ready_to_provision').length,
      completed: applications.filter((a) => a.status === 'completed').length,
    };
  }, [applications]);

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase().replace(/\s+/g, '');
    return applications.filter((app) => {
      if (statusFilter !== 'all' && app.status !== statusFilter) return false;
      if (vehicleFilter !== 'all' && app.vehicleType !== vehicleFilter) return false;
      if (!q) return true;
      const fields = [
        app.id,
        app.driverName,
        app.phone,
        app.secondaryPhone ?? '',
        app.licensePlate,
        app.fleetName,
        app.pddUid,
        app.idNumber ?? '',
        app.bankName ?? '',
        app.bankAccountName ?? '',
        ...(app.familiarDistricts ?? []),
        ...(app.assignedDistricts ?? []),
      ];
      return fields.some((f) => f.toLowerCase().replace(/\s+/g, '').includes(q));
    });
  }, [applications, searchQuery, statusFilter, vehicleFilter]);

  const handleLogout = async () => {
    try {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
      });
    } catch {
      // ignore logout network error
    }
    onSetAdminToken(null);
    onNotify('已登出專員後台。', 'info');
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    if (newPassword.trim().length < 6) {
      onNotify('新密碼至少需要 6 個字元。', 'error');
      return;
    }
    setChangingPassword(true);
    try {
      const res = await fetch('/api/admin/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const payload = (await res.json()) as { error?: string; token?: string };
      if (!res.ok || !payload.token) {
        onNotify(payload.error || '更新密碼失敗。', 'error');
        return;
      }
      onSetAdminToken(payload.token);
      setCurrentPassword('');
      setNewPassword('');
      onNotify('專員後台密碼已更新。', 'success');
    } catch {
      onNotify('無法連線至伺服器，請稍後再試。', 'error');
    } finally {
      setChangingPassword(false);
    }
  };

  const handleSaveCase = async () => {
    if (!selectedApp || !adminToken) return;
    setSavingCase(true);
    try {
      const res = await fetch(`/api/admin/applications/${encodeURIComponent(selectedApp.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          status: draftStatus,
          hkzmAccount: draftHkzmAccount.trim(),
          hkzmTempPassword: draftHkzmPassword.trim(),
          thirdAppAccount: draftThirdAccount.trim(),
          thirdAppTempPassword: draftThirdPassword.trim(),
          specialistNote: draftNote.trim(),
          assignedDistricts: draftAssignedDistricts,
        }),
      });
      const payload = (await res.json()) as {
        application?: DriverApplication;
        error?: string;
      };
      if (res.status === 401) {
        onSetAdminToken(null);
        onNotify('登入已過期，請重新登入。', 'info');
        return;
      }
      if (!res.ok || !payload.application) {
        onNotify(payload.error || '儲存案件失敗。', 'error');
        return;
      }
      const saved = payload.application;
      setApplications((prev) => prev.map((item) => (item.id === saved.id ? saved : item)));
      onNotify(`已儲存案件 ${saved.id} 並同步至伺服器。`, 'success');
    } catch {
      onNotify('無法連線至伺服器，請稍後再試。', 'error');
    } finally {
      setSavingCase(false);
    }
  };

  const handleSaveDriverProfile = async (payloadData: UpdateDriverProfilePayload) => {
    if (!selectedApp || !adminToken) return;
    setSavingProfile(true);
    try {
      const res = await fetch(
        `/api/admin/applications/${encodeURIComponent(selectedApp.id)}/profile`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify(payloadData),
        }
      );
      const payload = (await res.json()) as {
        application?: DriverApplication;
        error?: string;
      };
      if (res.status === 401) {
        onSetAdminToken(null);
        onNotify('登入已過期，請重新登入。', 'info');
        return;
      }
      if (!res.ok || !payload.application) {
        onNotify(payload.error || '儲存司機資料失敗。', 'error');
        return;
      }
      const saved = payload.application;
      setApplications((prev) => prev.map((item) => (item.id === saved.id ? saved : item)));
      if (
        payloadData.idPhotoDataUrl ||
        payloadData.removeIdPhoto ||
        payloadData.bankCardPhotoDataUrl ||
        payloadData.removeBankCardPhoto
      ) {
        setPhotoVersion((v) => v + 1);
      }
      setShowEditProfile(false);
      onNotify(`已更新並儲存 ${saved.driverName}（${saved.id}）的所有資料。`, 'success');
    } catch {
      onNotify('無法連線至伺服器，請稍後再試。', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/admin/applications/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      if (!res.ok) {
        const payload = (await res.json()) as { error?: string };
        onNotify(payload.error || '刪除失敗。', 'error');
        return;
      }
      setApplications((prev) => {
        const remaining = prev.filter((a) => a.id !== id);
        if (selectedId === id) {
          setSelectedId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
      setConfirmDeleteId(null);
      onNotify(`已刪除案件 ${id}。`, 'info');
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    }
  };

  const handleSeedDemo = async () => {
    if (!adminToken) return;
    try {
      const res = await fetch('/api/admin/applications/seed-demo', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const payload = (await res.json()) as {
        applications?: DriverApplication[];
        error?: string;
      };
      if (!res.ok) {
        onNotify(payload.error || '載入示範資料失敗。', 'error');
        return;
      }
      const list = payload.applications ?? [];
      setApplications(list);
      if (!selectedId && list[0]) setSelectedId(list[0].id);
      onNotify('已載入示範司機案件。', 'success');
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    }
  };

  const handleSaveApp2 = async () => {
    if (!adminToken) return;
    setSavingApp2(true);
    try {
      const res = await fetch('/api/admin/config/second-app', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          enabled: app2Draft.enabled,
          name: app2Draft.name.trim() || '港珠澳快運 App',
          downloadHint: app2Draft.downloadHint.trim(),
          downloadUrl: app2Draft.downloadUrl.trim(),
          reminder:
            app2Draft.reminder.trim() ||
            '我已下載並安裝「港珠澳快運 App」，等待專員開通後提供帳號',
        }),
      });
      const payload = (await res.json()) as {
        secondAppConfig?: SecondAppConfig;
        error?: string;
      };
      if (res.status === 401) {
        onSetAdminToken(null);
        onNotify('登入已過期，請重新登入。', 'info');
        return;
      }
      if (!res.ok || !payload.secondAppConfig) {
        onNotify(payload.error || '儲存設定失敗。', 'error');
        return;
      }
      onSecondAppConfigUpdated(payload.secondAppConfig);
      onNotify('已更新第 2 個 App（港珠澳快運）設定，所有裝置將即時同步。', 'success');
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setSavingApp2(false);
    }
  };

  const handleSaveApp3 = async () => {
    if (!adminToken) return;
    setSavingApp3(true);
    try {
      const res = await fetch('/api/admin/config/third-app', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          enabled: app3Draft.enabled,
          visibleToDrivers: app3Draft.visibleToDrivers !== false,
          name: app3Draft.name.trim() || '第 3 個指定 App',
          downloadHint: app3Draft.downloadHint.trim(),
          downloadUrl: app3Draft.downloadUrl.trim(),
          reminder:
            app3Draft.reminder.trim() ||
            '我已下載並安裝此 App，了解需由忠迅物流有限公司開通帳戶後提供登入資料。',
        }),
      });
      const payload = (await res.json()) as {
        thirdAppConfig?: ThirdAppConfig;
        error?: string;
      };
      if (res.status === 401) {
        onSetAdminToken(null);
        onNotify('登入已過期，請重新登入。', 'info');
        return;
      }
      if (!res.ok || !payload.thirdAppConfig) {
        onNotify(payload.error || '儲存設定失敗。', 'error');
        return;
      }
      onThirdAppConfigUpdated(payload.thirdAppConfig);
      onNotify('已更新第 3 個 App 設定，所有裝置將即時同步。', 'success');
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setSavingApp3(false);
    }
  };

  const parsedRecipientsPreview = useMemo(() => {
    return emailRecipientsText
      .split(/[,;\n\r\s]+/)
      .map((item) => item.trim())
      .filter(Boolean);
  }, [emailRecipientsText]);

  const handleSaveEmailConfig = async () => {
    if (!adminToken) return;
    setSavingEmailCfg(true);
    try {
      const res = await fetch('/api/admin/config/email-notifications', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          enabled: emailEnabledDraft,
          recipients: emailRecipientsText,
        }),
      });
      const rawText = await res.text();
      let payload: {
        emailNotificationConfig?: EmailNotificationConfig;
        smtpConfigured?: boolean;
        fromAddress?: string;
        error?: string;
      } = {};
      try {
        payload = rawText ? (JSON.parse(rawText) as typeof payload) : {};
      } catch {
        onNotify(`伺服器回應異常（HTTP ${res.status}），請檢查後端服務狀態。`, 'error');
        return;
      }
      if (res.status === 401) {
        onSetAdminToken(null);
        onNotify('登入已過期，請重新登入。', 'info');
        return;
      }
      if (!res.ok || !payload.emailNotificationConfig) {
        onNotify(payload.error || `儲存電郵通知設定失敗（HTTP ${res.status}）。`, 'error');
        return;
      }
      setEmailEnabledDraft(payload.emailNotificationConfig.enabled);
      setEmailRecipientsText(payload.emailNotificationConfig.recipients.join('\n'));
      setSmtpConfigured(Boolean(payload.smtpConfigured));
      setSmtpFromAddress(payload.fromAddress || '');
      onNotify(
        payload.emailNotificationConfig.enabled
          ? `已啟用並儲存 ${payload.emailNotificationConfig.recipients.length} 個通知電郵。`
          : '已儲存並關閉電郵通知。',
        'success'
      );
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setSavingEmailCfg(false);
    }
  };

  const handleSendTestEmail = async () => {
    if (!adminToken) return;
    setTestingEmail(true);
    try {
      const res = await fetch('/api/admin/config/email-notifications/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ recipients: emailRecipientsText }),
      });
      const rawText = await res.text();
      let payload: {
        ok?: boolean;
        sentTo?: string[];
        error?: string;
      } = {};
      try {
        payload = rawText ? (JSON.parse(rawText) as typeof payload) : {};
      } catch {
        onNotify(`伺服器回應異常（HTTP ${res.status}），請檢查後端日誌與 SMTP 埠是否開放。`, 'error');
        return;
      }
      if (res.status === 401) {
        onSetAdminToken(null);
        onNotify('登入已過期，請重新登入。', 'info');
        return;
      }
      if (!res.ok || !payload.ok) {
        onNotify(payload.error || `寄送測試電郵失敗（HTTP ${res.status}）。`, 'error');
        return;
      }
      onNotify(`已寄送測試電郵至：${(payload.sentTo ?? []).join('、')}`, 'success');
    } catch {
      onNotify('無法連線至伺服器。', 'error');
    } finally {
      setTestingEmail(false);
    }
  };

  const handleCopyUid = async (uid: string) => {
    const ok = await copyToClipboard(uid);
    onNotify(ok ? `已複製拼多多 UID：${uid}` : '複製失敗', ok ? 'success' : 'error');
  };

  const handleCopyOpenNotice = async () => {
    if (!selectedApp) return;
    const previewApp: DriverApplication = {
      ...selectedApp,
      hkzmAccount: draftHkzmAccount.trim(),
      hkzmTempPassword: draftHkzmPassword.trim(),
      thirdAppAccount: draftThirdAccount.trim(),
      thirdAppTempPassword: draftThirdPassword.trim(),
    };
    const ok = await copyToClipboard(
      buildAccountReadyMessage(previewApp, secondAppConfig, thirdAppConfig)
    );
    onNotify(
      ok ? '已複製開通通知（含 App 下載網址與帳號），可直接貼到 WhatsApp。' : '複製失敗',
      ok ? 'success' : 'error'
    );
  };

  if (authStatus.loading) {
    return (
      <section className="mx-auto max-w-md px-4 py-20 text-center text-sm text-slate-500">
        正在確認專員後台登入狀態…
      </section>
    );
  }

  if (!adminToken) {
    return (
      <AdminAuthGate
        configured={authStatus.configured}
        source={authStatus.source}
        onAuthenticated={(token, source) => {
          onSetAdminToken(token);
          setAuthStatus({ loading: false, configured: true, source });
          onNotify('已登入專員管理後台。', 'success');
        }}
      />
    );
  }

  return (
    <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 animate-subtle-rise">
      {/* Header */}
      <div className="mb-6 flex flex-col gap-4 border-b border-slate-200 pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <span>{COMPANY_NAME}</span>
            <span aria-hidden="true">·</span>
            <span>招攬司機專員後台</span>
            <span aria-hidden="true">·</span>
            <span>已連接伺服器跨裝置同步</span>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#0F2D59] sm:text-3xl">
            入職審核與雙 App 開戶管理
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setAdminTab('applications')}
              className={`h-8 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                adminTab === 'applications'
                  ? 'bg-white text-[#0F2D59] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              申請案件
            </button>
            <button
              type="button"
              onClick={() => setAdminTab('fleets')}
              className={`inline-flex h-8 items-center gap-1 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                adminTab === 'fleets'
                  ? 'bg-white text-[#0F2D59] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="h-3.5 w-3.5" />
              車隊入駐
              {pendingFleetCount > 0 && (
                <span className="ml-0.5 font-mono text-[11px] font-bold text-[#0057C2] tabular-nums">
                  {pendingFleetCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setAdminTab('finance')}
              className={`inline-flex h-8 items-center gap-1 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                adminTab === 'finance'
                  ? 'bg-white text-[#0F2D59] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              財務／服務費單
              {pendingFeedbackCount > 0 && (
                <span className="ml-0.5 font-mono text-[11px] font-bold text-[#EA580C] tabular-nums">
                  {pendingFeedbackCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setAdminTab('app_configs')}
              className={`inline-flex h-8 items-center gap-1 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                adminTab === 'app_configs'
                  ? 'bg-white text-[#0F2D59] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
              App 設定
            </button>
            <button
              type="button"
              onClick={() => setAdminTab('notifications')}
              className={`inline-flex h-8 items-center gap-1 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                adminTab === 'notifications'
                  ? 'bg-white text-[#0F2D59] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              電郵通知
            </button>
            <button
              type="button"
              onClick={() => setAdminTab('security')}
              className={`inline-flex h-8 items-center gap-1 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                adminTab === 'security'
                  ? 'bg-white text-[#0F2D59] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              密碼設定
            </button>
          </div>

          {adminTab === 'applications' && (
            <>
              <button
                type="button"
                disabled={loadingApps}
                onClick={() => void loadServerApplications(adminToken)}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingApps ? 'animate-spin' : ''}`} />
                重新整理
              </button>

              <button
                type="button"
                onClick={() => {
                  exportApplicationsCsv(filteredApps);
                  onNotify(`已匯出 ${filteredApps.length} 筆案件 CSV 報表。`, 'success');
                }}
                disabled={filteredApps.length === 0}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                匯出 CSV
              </button>

              <button
                type="button"
                onClick={() => {
                  exportApplicationsExcel(filteredApps);
                  onNotify(`已匯出 ${filteredApps.length} 筆案件 Excel（.xlsx）報表。`, 'success');
                }}
                disabled={filteredApps.length === 0}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#15803D] bg-[#F0FDF4] px-3 text-xs font-semibold text-[#166534] hover:bg-[#DCFCE7] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                匯出 Excel
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            登出
          </button>
        </div>
      </div>

      {/* Tab: Fleet Onboarding */}
      {adminTab === 'fleets' && (
        <AdminFleetsTab
          adminToken={adminToken}
          fleets={fleets}
          onFleetsChange={setFleets}
          onSessionExpired={handleSessionExpired}
          onNotify={onNotify}
        />
      )}

      {/* Tab: Finance Statements */}
      {adminTab === 'finance' && (
        <FinanceStatementsTab
          adminToken={adminToken}
          applications={applications}
          fleets={fleets}
          onSessionExpired={handleSessionExpired}
          onFeedbackCountChange={setPendingFeedbackCount}
          onNotify={onNotify}
        />
      )}

      {/* Tab: Email Notifications */}
      {adminTab === 'notifications' && (
        <div className="max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
          <p className="text-xs font-semibold text-[#0057C2]">自動通知設定</p>
          <h2 className="mt-1 text-lg font-bold text-[#0F2D59]">新司機登記電郵通知</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            當司機完成填寫並送出入職資料後，系統可自動寄送一封摘要通知至下方指定的一個或多個電郵地址（為保障私隱，信內會遮罩身份證與銀行號碼且不附帶相片）。
          </p>

          <div
            className={`mt-5 rounded-xl border px-4 py-3 text-xs leading-relaxed ${
              smtpConfigured
                ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]'
                : 'border-[#FDBA74] bg-[#FFF7ED] text-[#9A3412]'
            }`}
          >
            {loadingEmailCfg ? (
              '正在檢查伺服器寄信設定…'
            ) : smtpConfigured ? (
              <>
                伺服器 SMTP 寄信服務已就緒{smtpFromAddress ? `（寄件者：${smtpFromAddress}）` : ''}。
              </>
            ) : (
              <>
                伺服器尚未設定 SMTP 參數。請於 VPS 的 <span className="font-mono">.env</span>{' '}
                填入 <span className="font-mono">SMTP_HOST</span>、
                <span className="font-mono">SMTP_PORT</span>、
                <span className="font-mono">SMTP_USER</span>、
                <span className="font-mono">SMTP_PASS</span>（選填{' '}
                <span className="font-mono">SMTP_FROM</span>）並重啟 PM2 服務後，即可正常寄信。
              </>
            )}
          </div>

          <div className="mt-6 space-y-5">
            <label className="flex min-h-[52px] cursor-pointer items-center justify-between gap-4 rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">啟用新案件電郵通知</p>
                <p className="text-xs text-slate-500">
                  開啟後，每當有新司機提交登記，即自動寄信給下方所有指定電郵
                </p>
              </div>
              <input
                type="checkbox"
                checked={emailEnabledDraft}
                onChange={(e) => setEmailEnabledDraft(e.target.checked)}
                className="h-5 w-5 shrink-0 accent-[#0057C2]"
              />
            </label>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="notify-emails" className="block text-sm font-semibold text-slate-900">
                  收件電郵地址（支援一個或多個）
                </label>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  已填入 {parsedRecipientsPreview.length} 個
                </span>
              </div>
              <textarea
                id="notify-emails"
                rows={4}
                placeholder={'例如：\nops@company.com\nadmin@company.com'}
                value={emailRecipientsText}
                onChange={(e) => setEmailRecipientsText(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-xs leading-relaxed text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#0057C2]"
              />
              <p className="mt-1.5 text-xs text-slate-500">
                可使用逗號（,）、分號（;）或換行分隔多個電郵地址，最多支援 20 個收件電郵。
              </p>
            </div>

            <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={testingEmail || !smtpConfigured || parsedRecipientsPreview.length === 0}
                onClick={() => void handleSendTestEmail()}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-4 w-4" />
                {testingEmail ? '寄送測試中…' : '寄送測試電郵'}
              </button>
              <button
                type="button"
                disabled={savingEmailCfg}
                onClick={() => void handleSaveEmailConfig()}
                className="inline-flex h-11 items-center justify-center rounded-lg bg-[#0057C2] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#00449E] disabled:opacity-60 cursor-pointer"
              >
                {savingEmailCfg ? '儲存中…' : '儲存通知設定'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Security */}
      {adminTab === 'security' && (
        <div className="max-w-lg rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
          <h2 className="text-lg font-bold text-[#0F2D59]">專員後台密碼管理</h2>
          {authStatus.source === 'env' ? (
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              目前密碼由 <span className="font-mono">.env</span> / <strong>Settings &gt; Secrets</strong> 的{' '}
              <span className="font-mono">ADMIN_PASSWORD</span> 環境變數管理。如需修改，請更新後重啟服務。
            </p>
          ) : (
            <form onSubmit={handleChangePassword} className="mt-5 space-y-4">
              <div>
                <label htmlFor="cur-pw" className="block text-sm font-semibold text-slate-900">
                  目前密碼
                </label>
                <input
                  id="cur-pw"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#0057C2]"
                />
              </div>
              <div>
                <label htmlFor="new-pw" className="block text-sm font-semibold text-slate-900">
                  新密碼（至少 6 個字元）
                </label>
                <input
                  id="new-pw"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#0057C2]"
                />
              </div>
              <button
                type="submit"
                disabled={changingPassword}
                className="inline-flex h-11 items-center justify-center rounded-lg bg-[#0057C2] px-6 text-sm font-semibold text-white hover:bg-[#00449E] disabled:opacity-60 cursor-pointer"
              >
                {changingPassword ? '更新中…' : '更新專員密碼'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Tab: App 2 & App 3 Config */}
      {adminTab === 'app_configs' && (
        <div className="space-y-6">
          <div className="max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
            <p className="text-xs font-semibold text-[#0057C2]">第 2 個指定 App</p>
            <h2 className="mt-1 text-lg font-bold text-[#0F2D59]">港珠澳快運 APK 下載與顯示設定</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              您可在此修改第 2 個 App（港珠澳快運）的名稱、下載網址、說明與勾選文字，儲存後會直接更新伺服器並同步至所有司機手機與電腦。
            </p>

            <div className="mt-6 space-y-5">
              <label className="flex min-h-[52px] cursor-pointer items-center justify-between gap-4 rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 py-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900">啟用第 2 個 App 安裝步驟</p>
                  <p className="text-xs text-slate-500">開啟後司機須確認下載安裝，後台並提供專屬帳號回填欄</p>
                </div>
                <input
                  type="checkbox"
                  checked={app2Draft.enabled}
                  onChange={(e) => setApp2Draft((prev) => ({ ...prev, enabled: e.target.checked }))}
                  className="h-5 w-5 accent-[#0057C2]"
                />
              </label>

              <div>
                <label htmlFor="app2-name" className="block text-sm font-semibold text-slate-900">
                  App 名稱
                </label>
                <input
                  id="app2-name"
                  type="text"
                  value={app2Draft.name}
                  onChange={(e) => setApp2Draft((prev) => ({ ...prev, name: e.target.value }))}
                  className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#0057C2]"
                />
              </div>

              <div>
                <label htmlFor="app2-hint" className="block text-sm font-semibold text-slate-900">
                  下載與操作說明
                </label>
                <textarea
                  id="app2-hint"
                  rows={3}
                  value={app2Draft.downloadHint}
                  onChange={(e) => setApp2Draft((prev) => ({ ...prev, downloadHint: e.target.value }))}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0057C2]"
                />
              </div>

              <div>
                <label htmlFor="app2-url" className="block text-sm font-semibold text-slate-900">
                  官方下載連結（APK URL）
                </label>
                <input
                  id="app2-url"
                  type="url"
                  value={app2Draft.downloadUrl}
                  onChange={(e) => setApp2Draft((prev) => ({ ...prev, downloadUrl: e.target.value }))}
                  className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-xs text-slate-900 focus:border-[#0057C2]"
                />
              </div>

              <div>
                <label htmlFor="app2-reminder" className="block text-sm font-semibold text-slate-900">
                  司機勾選確認文字
                </label>
                <input
                  id="app2-reminder"
                  type="text"
                  value={app2Draft.reminder}
                  onChange={(e) => setApp2Draft((prev) => ({ ...prev, reminder: e.target.value }))}
                  className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#0057C2]"
                />
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  disabled={savingApp2}
                  onClick={() => void handleSaveApp2()}
                  className="inline-flex h-11 items-center justify-center rounded-lg bg-[#0057C2] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#00449E] disabled:opacity-60 cursor-pointer"
                >
                  {savingApp2 ? '儲存中…' : '儲存第 2 個 App 設定'}
                </button>
              </div>
            </div>
          </div>

          <div className="max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
            <p className="text-xs font-semibold text-[#0057C2]">第 3 個指定 App</p>
            <h2 className="mt-1 text-lg font-bold text-[#0F2D59]">第 3 個指定安裝 App 設定</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              您可在此修改第 3 個 App 的名稱、下載網址、說明與勾選文字，儲存後會直接更新伺服器並同步至所有司機手機與電腦。
            </p>

            <div className="mt-6 space-y-5">
              <label className="flex min-h-[52px] cursor-pointer items-center justify-between gap-4 rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 py-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900">啟用第 3 個 App 安裝步驟</p>
                  <p className="text-xs text-slate-500">開啟後後台提供專屬帳號回填欄</p>
                </div>
                <input
                  type="checkbox"
                  checked={app3Draft.enabled}
                  onChange={(e) => setApp3Draft((prev) => ({ ...prev, enabled: e.target.checked }))}
                  className="h-5 w-5 accent-[#0057C2]"
                />
              </label>

              <label
                className={`flex min-h-[52px] cursor-pointer items-center justify-between gap-4 rounded-xl border px-4 py-3 transition-colors ${
                  !app3Draft.enabled
                    ? 'border-slate-200 bg-slate-50 opacity-60'
                    : app3Draft.visibleToDrivers !== false
                      ? 'border-slate-200 bg-[#F8FAFC]'
                      : 'border-[#FDBA74] bg-[#FFF7ED]'
                }`}
              >
                <div>
                  <p className="text-sm font-semibold text-slate-900">顯示給司機看</p>
                  <p className="text-xs text-slate-500">
                    開啟時，司機入職登記、教學指引與進度查詢頁皆會顯示此 App 並要求勾選確認；關閉時僅保留後台設定供內部管理
                  </p>
                </div>
                <input
                  type="checkbox"
                  disabled={!app3Draft.enabled}
                  checked={app3Draft.enabled && app3Draft.visibleToDrivers !== false}
                  onChange={(e) =>
                    setApp3Draft((prev) => ({ ...prev, visibleToDrivers: e.target.checked }))
                  }
                  className="h-5 w-5 shrink-0 accent-[#0057C2]"
                />
              </label>

              <div>
                <label htmlFor="app3-name" className="block text-sm font-semibold text-slate-900">
                  App 名稱
                </label>
                <input
                  id="app3-name"
                  type="text"
                  value={app3Draft.name}
                  onChange={(e) => setApp3Draft((prev) => ({ ...prev, name: e.target.value }))}
                  className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#0057C2]"
                />
              </div>

              <div>
                <label htmlFor="app3-hint" className="block text-sm font-semibold text-slate-900">
                  下載與操作說明
                </label>
                <textarea
                  id="app3-hint"
                  rows={3}
                  value={app3Draft.downloadHint}
                  onChange={(e) => setApp3Draft((prev) => ({ ...prev, downloadHint: e.target.value }))}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0057C2]"
                />
              </div>

              <div>
                <label htmlFor="app3-url" className="block text-sm font-semibold text-slate-900">
                  官方下載連結（APK URL）
                </label>
                <input
                  id="app3-url"
                  type="url"
                  value={app3Draft.downloadUrl}
                  onChange={(e) => setApp3Draft((prev) => ({ ...prev, downloadUrl: e.target.value }))}
                  className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-xs text-slate-900 focus:border-[#0057C2]"
                />
              </div>

              <div>
                <label htmlFor="app3-reminder" className="block text-sm font-semibold text-slate-900">
                  司機勾選確認文字
                </label>
                <input
                  id="app3-reminder"
                  type="text"
                  value={app3Draft.reminder}
                  onChange={(e) => setApp3Draft((prev) => ({ ...prev, reminder: e.target.value }))}
                  className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#0057C2]"
                />
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  disabled={savingApp3}
                  onClick={() => void handleSaveApp3()}
                  className="inline-flex h-11 items-center justify-center rounded-lg bg-[#0057C2] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#00449E] disabled:opacity-60 cursor-pointer"
                >
                  {savingApp3 ? '儲存中…' : '儲存第 3 個 App 設定'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Applications */}
      {adminTab === 'applications' && (
        <>
          <div className="mb-6 grid grid-cols-2 divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <div className="p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500">待專員審核</p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-[#0F2D59] tabular-nums">
                {metrics.pendingReview}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500">需補件／核對</p>
              <p
                className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
                  metrics.uidIssues > 0 ? 'text-[#EA580C]' : 'text-slate-900'
                }`}
              >
                {metrics.uidIssues}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500">已核對待開戶</p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-[#0057C2] tabular-nums">
                {metrics.readyToProvision}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500">已開通完成</p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-[#15803D] tabular-nums">
                {metrics.completed}
              </p>
            </div>
          </div>

          <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative flex-1 lg:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜尋姓名、車牌、UID、車隊、行政區或案件編號…"
                className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className={`h-8 rounded-md px-2.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                    statusFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-sm font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  全部 ({metrics.total})
                </button>
                {STATUS_ORDER.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`h-8 rounded-md px-2.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                      statusFilter === st
                        ? 'bg-white text-slate-900 shadow-sm font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {STATUS_LABELS[st]}
                  </button>
                ))}
              </div>

              <select
                aria-label="篩選車輛類型"
                value={vehicleFilter}
                onChange={(e) => setVehicleFilter(e.target.value as VehicleFilter)}
                className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 focus:border-[#0057C2]"
              >
                <option value="all">全部車型</option>
                {VEHICLE_TYPES.map((vt) => (
                  <option key={vt} value={vt}>
                    {vt}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              {loadingApps ? (
                <div className="p-12 text-center text-sm text-slate-500">正在同步最新司機案件…</div>
              ) : applications.length === 0 ? (
                <div className="p-12 text-center">
                  <Database className="mx-auto h-8 w-8 text-slate-300" />
                  <p className="mt-3 text-base font-semibold text-slate-900">目前尚無司機入職案件</p>
                  <p className="mt-1 text-sm text-slate-500">
                    當司機透過手機或電腦送出入職登記後，案件會即時顯示在此列表。
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleSeedDemo()}
                    className="mt-4 inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    載入 2 筆示範案件（供測試）
                  </button>
                </div>
              ) : filteredApps.length === 0 ? (
                <div className="p-12 text-center">
                  <p className="text-base font-semibold text-slate-900">沒有符合條件的案件</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setStatusFilter('all');
                      setVehicleFilter('all');
                    }}
                    className="mt-4 inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    清除全部篩選
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[660px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-[#F8FAFC] text-xs font-semibold text-slate-500">
                        <th className="px-4 py-3">車牌 / 司機</th>
                        <th className="px-4 py-3">車隊 · 車型</th>
                        <th className="px-4 py-3">拼多多 UID</th>
                        <th className="px-4 py-3">處理狀態</th>
                        <th className="px-4 py-3 text-right">提交時間</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredApps.map((app) => {
                        const isSelected = app.id === selectedId;
                        return (
                          <tr
                            key={app.id}
                            onClick={() => setSelectedId(app.id)}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? 'bg-[#EFF6FF]' : 'hover:bg-slate-50'
                            }`}
                          >
                            <td className="px-4 py-3">
                              <p className="font-mono text-sm font-semibold text-[#0F2D59] tabular-nums">
                                {app.licensePlate}
                              </p>
                              <p className="text-xs text-slate-600">{app.driverName}</p>
                            </td>
                            <td className="px-4 py-3">
                              <p className="text-sm text-slate-800">{app.vehicleType}</p>
                              <p className="max-w-[160px] truncate text-xs text-slate-500">
                                {app.fleetName}
                              </p>
                              {app.assignedDistricts && app.assignedDistricts.length > 0 ? (
                                <p className="max-w-[160px] truncate text-[11px] font-medium text-[#0057C2]">
                                  負責：{app.assignedDistricts.join('、')}
                                </p>
                              ) : app.familiarDistricts && app.familiarDistricts.length > 0 ? (
                                <p className="max-w-[160px] truncate text-[11px] text-slate-400">
                                  熟悉：{app.familiarDistricts.join('、')}
                                </p>
                              ) : null}
                            </td>
                            <td className="px-4 py-3 font-mono text-sm font-medium text-slate-900 tabular-nums">
                              {app.pddUid}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`text-xs font-semibold ${
                                  app.status === 'completed'
                                    ? 'text-[#15803D]'
                                    : app.status === 'uid_issue'
                                      ? 'text-[#EA580C]'
                                      : app.status === 'ready_to_provision'
                                        ? 'text-[#0057C2]'
                                        : 'text-slate-700'
                                }`}
                              >
                                {STATUS_LABELS[app.status]}
                              </span>
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                {app.driverAccount
                                  ? app.driverAccount.enabled
                                    ? '已開通登入'
                                    : '登入已停用'
                                  : '未開通登入'}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                              {formatDateTime(app.createdAt)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <aside className="rounded-2xl border border-slate-200 bg-white p-5 lg:sticky lg:top-24">
              {!selectedApp ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  點選左側任一案件即可檢視資料並配置雙 App 登入帳號。
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="border-b border-slate-100 pb-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-medium text-slate-500 tabular-nums">
                          {selectedApp.id}
                        </p>
                        <h2 className="mt-0.5 text-lg font-bold text-[#0F2D59]">
                          {selectedApp.driverName} ·{' '}
                          <span className="font-mono tabular-nums">{selectedApp.licensePlate}</span>
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowEditProfile(true)}
                        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[#0057C2] bg-[#EFF6FF] px-2.5 text-xs font-semibold text-[#0057C2] hover:bg-[#DBEAFE] cursor-pointer whitespace-nowrap"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        修改資料
                      </button>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {(() => {
                        const aff = inferAffiliationType(selectedApp);
                        return aff === 'fleet' && selectedApp.fleetName
                          ? `${AFFILIATION_LABELS.fleet}（${selectedApp.fleetName}）`
                          : AFFILIATION_LABELS[aff];
                      })()}{' '}
                      · {selectedApp.vehicleType}
                    </p>
                    <p className="mt-1 text-xs text-slate-700">
                      主要：<span className="font-mono font-medium tabular-nums">{selectedApp.phone}</span>
                      {selectedApp.secondaryPhone ? (
                        <>
                          {' '}· 副：
                          <span className="font-mono font-medium tabular-nums">
                            {selectedApp.secondaryPhone}
                          </span>
                        </>
                      ) : null}
                    </p>
                  </div>

                  {/* Settlement & Bank Info */}
                  <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">服務費結算方式</span>
                      <span className="font-semibold text-[#0F2D59]">
                        {selectedApp.settlementMethod
                          ? SETTLEMENT_LABELS[selectedApp.settlementMethod]
                          : inferAffiliationType(selectedApp) === 'fleet'
                            ? SETTLEMENT_LABELS.fleet_managed
                            : '未指定'}
                      </span>
                    </div>
                    {selectedApp.settlementMethod === 'bank_transfer' && (
                      <div className="mt-1.5 space-y-2 border-t border-slate-200 pt-2">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-500">銀行名稱</span>
                            <span className="font-medium text-slate-900">{selectedApp.bankName || '—'}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-500">戶口名稱</span>
                            <span className="font-medium text-slate-900">
                              {selectedApp.bankAccountName || '—'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-500">戶口號碼</span>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              {selectedApp.bankAccountNumber || '—'}
                            </span>
                          </div>
                        </div>

                        {selectedApp.hasBankCardPhoto ? (
                          loadingBankCardPhoto ? (
                            <p className="text-xs text-slate-500">正在安全載入銀行咭相片…</p>
                          ) : bankCardPhotoError ? (
                            <p className="text-xs text-[#C2410C]">{bankCardPhotoError}</p>
                          ) : bankCardPhotoUrl ? (
                            <button
                              type="button"
                              onClick={() =>
                                setZoomedPhoto({
                                  src: bankCardPhotoUrl,
                                  title: `${selectedApp.driverName} · 銀行咭相片（${selectedApp.bankName || ''} ${selectedApp.bankAccountNumber || ''}）`,
                                })
                              }
                              className="block w-full overflow-hidden rounded-lg border border-slate-200 bg-white hover:border-[#0057C2] cursor-zoom-in"
                            >
                              <img
                                src={bankCardPhotoUrl}
                                alt={`${selectedApp.driverName} 的銀行咭相片`}
                                className="h-32 w-full object-contain bg-white"
                              />
                              <span className="block border-t border-slate-100 py-1 text-[11px] font-medium text-[#0057C2]">
                                銀行咭相片 · 點擊放大檢視
                              </span>
                            </button>
                          ) : null
                        ) : (
                          <p className="text-xs text-slate-400">未上傳銀行咭相片</p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Familiar & Assigned Districts */}
                  <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5 text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-[#0F2D59]">
                      <MapPin className="h-3.5 w-3.5" />
                      <span>行政區資料</span>
                    </div>
                    <div>
                      <p className="text-slate-500">司機熟悉的行政區</p>
                      <p className="mt-0.5 font-medium text-slate-900">
                        {selectedApp.familiarDistricts && selectedApp.familiarDistricts.length > 0
                          ? selectedApp.familiarDistricts.join('、')
                          : '司機未填寫'}
                      </p>
                    </div>
                  </div>

                  {/* ID Number & Authenticated ID Photo */}
                  <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F2D59]">
                        <IdCard className="h-3.5 w-3.5" />
                        <span>身份證資料</span>
                      </div>
                      <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {selectedApp.idNumber || '未填寫'}
                      </span>
                    </div>

                    {selectedApp.hasIdPhoto ? (
                      loadingIdPhoto ? (
                        <p className="text-xs text-slate-500">正在安全載入證件相片…</p>
                      ) : idPhotoError ? (
                        <p className="text-xs text-[#C2410C]">{idPhotoError}</p>
                      ) : idPhotoUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            setZoomedPhoto({
                              src: idPhotoUrl,
                              title: `${selectedApp.driverName} · 身份證相片（${selectedApp.idNumber || '未填寫'}）`,
                            })
                          }
                          className="block w-full overflow-hidden rounded-lg border border-slate-200 bg-white hover:border-[#0057C2] cursor-zoom-in"
                        >
                          <img
                            src={idPhotoUrl}
                            alt={`${selectedApp.driverName} 的身份證相片`}
                            className="h-36 w-full object-contain bg-white"
                          />
                          <span className="block border-t border-slate-100 py-1 text-[11px] font-medium text-[#0057C2]">
                            點擊放大檢視
                          </span>
                        </button>
                      ) : null
                    ) : (
                      <p className="text-xs text-slate-400">未上傳身份證相片</p>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs text-slate-500">拼多多商家版帳戶 UID</p>
                        <p className="mt-0.5 font-mono text-lg font-bold text-[#0F2D59] tabular-nums">
                          {selectedApp.pddUid}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyUid(selectedApp.pddUid)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                      >
                        <ClipboardCopy className="h-3.5 w-3.5" />
                        複製 UID
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3 border-t border-slate-100 pt-3.5">
                    <div>
                      <label htmlFor="case-status" className="block text-xs font-semibold text-slate-700">
                        案件處理狀態
                      </label>
                      <select
                        id="case-status"
                        value={draftStatus}
                        onChange={(e) => setDraftStatus(e.target.value as ApplicationStatus)}
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-[#0057C2]"
                      >
                        {STATUS_ORDER.map((st) => (
                          <option key={st} value={st}>
                            {STATUS_LABELS[st]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <p className="mb-1.5 text-xs font-semibold text-slate-700">
                        現時司機負責的行政區（選填，可多選）
                      </p>
                      <DistrictMultiSelect
                        selected={draftAssignedDistricts}
                        onChange={setDraftAssignedDistricts}
                        compact
                        emptyHint="尚未指派負責行政區（選填）"
                      />
                    </div>

                    {secondAppConfig.enabled && (
                      <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5">
                        <p className="text-xs font-bold text-[#0F2D59]">{secondAppConfig.name} 帳戶</p>
                        <input
                          type="text"
                          aria-label={`${secondAppConfig.name}登入帳號`}
                          value={draftHkzmAccount}
                          onChange={(e) => setDraftHkzmAccount(e.target.value)}
                          placeholder="登入帳號（例如：ZX_KK2345）"
                          className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#0057C2]"
                        />
                        <input
                          type="text"
                          aria-label={`${secondAppConfig.name}初始密碼`}
                          value={draftHkzmPassword}
                          onChange={(e) => setDraftHkzmPassword(e.target.value)}
                          placeholder="初始密碼／登入指示"
                          className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
                        />
                      </div>
                    )}

                    {thirdAppConfig.enabled && (
                      <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-[#0F2D59]">{thirdAppConfig.name} 帳戶</p>
                          {thirdAppConfig.visibleToDrivers === false && (
                            <span className="text-[11px] font-medium text-[#9A3412]">對司機隱藏</span>
                          )}
                        </div>
                        <input
                          type="text"
                          aria-label={`${thirdAppConfig.name}登入帳號`}
                          value={draftThirdAccount}
                          onChange={(e) => setDraftThirdAccount(e.target.value)}
                          placeholder="登入帳號（例如：gj_kk2345）"
                          className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#0057C2]"
                        />
                        <input
                          type="text"
                          aria-label={`${thirdAppConfig.name}初始密碼`}
                          value={draftThirdPassword}
                          onChange={(e) => setDraftThirdPassword(e.target.value)}
                          placeholder="初始密碼／登入指示"
                          className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
                        />
                      </div>
                    )}

                    <div>
                      <label htmlFor="specialist-note" className="block text-xs font-semibold text-slate-700">
                        專員備註（司機查詢進度時可見）
                      </label>
                      <textarea
                        id="specialist-note"
                        rows={2}
                        value={draftNote}
                        onChange={(e) => setDraftNote(e.target.value)}
                        placeholder="填寫補件指示或開通提醒…"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0057C2]"
                      />
                    </div>
                  </div>

                  <DriverAccountCard
                    application={selectedApp}
                    adminToken={adminToken}
                    onAccountUpdated={handleDriverAccountUpdated}
                    onSessionExpired={handleSessionExpired}
                    onNotify={onNotify}
                  />

                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      disabled={savingCase}
                      onClick={() => void handleSaveCase()}
                      className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-[#0057C2] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#00449E] disabled:opacity-60 cursor-pointer"
                    >
                      {savingCase ? '儲存中…' : '儲存案件更新'}
                    </button>

                    <button
                      type="button"
                      onClick={handleCopyOpenNotice}
                      className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                    >
                      <ClipboardCopy className="h-3.5 w-3.5" />
                      一鍵複製 WhatsApp 開通通知
                    </button>

                    <div className="flex justify-end pt-1">
                      {confirmDeleteId !== selectedApp.id ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(selectedApp.id)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-[#C2410C] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          刪除此案件
                        </button>
                      ) : (
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-[#9A3412]">確定刪除？</span>
                          <button
                            type="button"
                            onClick={() => void handleDelete(selectedApp.id)}
                            className="font-semibold text-[#C2410C] hover:underline cursor-pointer"
                          >
                            確認刪除
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="text-slate-500 hover:text-slate-800 cursor-pointer"
                          >
                            取消
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </aside>
          </div>
        </>
      )}
      {showEditProfile && selectedApp && (
        <EditDriverProfileModal
          application={selectedApp}
          secondAppConfig={secondAppConfig}
          thirdAppConfig={thirdAppConfig}
          existingIdPhotoUrl={idPhotoUrl}
          existingBankCardPhotoUrl={bankCardPhotoUrl}
          saving={savingProfile}
          onClose={() => setShowEditProfile(false)}
          onSave={handleSaveDriverProfile}
          onNotify={onNotify}
        />
      )}

      {zoomedPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={zoomedPhoto.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          onClick={() => setZoomedPhoto(null)}
        >
          <div
            className="max-h-[92vh] w-full max-w-2xl overflow-hidden rounded-2xl bg-white p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="truncate text-sm font-semibold text-[#0F2D59]">
                {zoomedPhoto.title}
              </span>
              <button
                type="button"
                onClick={() => setZoomedPhoto(null)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                關閉
              </button>
            </div>
            <img
              src={zoomedPhoto.src}
              alt={zoomedPhoto.title}
              className="mx-auto max-h-[78vh] w-full rounded-lg border border-slate-200 bg-slate-50 object-contain"
            />
          </div>
        </div>
      )}
    </section>
  );
}
