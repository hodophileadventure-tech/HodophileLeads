import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useUIStore, useDataStore } from '../context/store';
import { leadsAPI, followUpsAPI, quoteRequestsAPI, adminAPI, notificationsAPI } from '../utils/api-service';
import { Navbar } from '../components/Navbar';
import { Sidebar } from '../components/Sidebar';
import { Button, Spinner } from '../components/common';
import type { Lead, FollowUp, QuoteRequest } from '../types';
import { formatKarachiDateTime } from '../utils/helpers';
import { normalizeFollowUp } from '../utils/followup-utils';
import { useFollowUpsQuery, useNotificationsQuery } from '../utils/queries';

type Page = 'dashboard' | 'leads' | 'followups' | 'analytics' | 'agent' | 'quoteinvoice' | 'pending-quotes' | 'pending-invoices' | 'quotation-approvals' | 'report-issue' | 'daily-reports' | 'dev-panel' | 'manager-quotations' | 'hotels' | 'itineraries' | 'quick-summary' | 'lead-transfer' | 'created-quotations' | 'admin-users' | 'admin-dashboard' | 'git-history' | 'tasks' | 'attendance' | 'trip-expenses' | 'assets' | 'my-assets' | 'accounts';

const AgentPanel = lazy(() => import('../components/AgentPanel'));
const Dashboard = lazy(() => import('../components/Dashboard').then((module) => ({ default: module.Dashboard })));
const CreatedQuotesPanel = lazy(() => import('../components/CreatedQuotesPanel'));
const ReportIssuePage = lazy(() => import('./ReportIssuePage'));
const DailyReportsPage = lazy(() => import('./DailyReportsPage'));
const DeveloperPanel = lazy(() => import('./DeveloperPanel'));
const TaskDashboard = lazy(() => import('../components/TaskDashboard').then((module) => ({ default: module.TaskDashboard })));
const CreativeWorkPanel = lazy(() => import('../components/CreativeWorkPanel').then((module) => ({ default: module.CreativeWorkPanel })));
const AnalyticsDashboard = lazy(() => import('../components/AnalyticsDashboard').then((module) => ({ default: module.AnalyticsDashboard })));
const PendingQuotesPanel = lazy(() => import('../components/PendingQuotesPanel').then((module) => ({ default: module.PendingQuotesPanel })));
const HotelsPanel = lazy(() => import('../components/HotelsPanel').then((module) => ({ default: module.HotelsPanel })));
const ManagerQuotationsPanel = lazy(() => import('../components/ManagerQuotationsPanel').then((module) => ({ default: module.ManagerQuotationsPanel })));
const AdminQuotationApprovalsPage = lazy(() => import('./AdminQuotationApprovalsPage'));
const QuoteInvoicePage = lazy(() => import('./QuoteInvoicePage').then((module) => ({ default: module.QuoteInvoicePage })));
const InvoicePage = lazy(() => import('./InvoicePage'));
const ItinerariesPanel = lazy(() => import('../components/ItinerariesPanel').then((module) => ({ default: module.ItinerariesPanel })));
const LeadsPage = lazy(() => import('./LeadsPage').then((module) => ({ default: module.LeadsPage })));
const QuickSummary = lazy(() => import('../components/QuickSummary').then((module) => ({ default: module.QuickSummary })));
const LeadTransferPanel = lazy(() => import('../components/LeadTransferPanel'));
const GitHistoryPanel = lazy(() => import('../components/GitHistoryPanel'));
const AdminPage = lazy(() => import('./AdminPage'));
const AttendancePage = lazy(() => import('./AttendancePage'));
const AdminRevenueDashboard = lazy(() => import('../components/AdminRevenueDashboard').then((module) => ({ default: module.AdminRevenueDashboard })));
const TripExpensesPanel = lazy(() => import('../components/TripExpensesPanel').then((module) => ({ default: module.TripExpensesPanel })));
const AssetsPanel = lazy(() => import('../components/AssetsPanel').then((module) => ({ default: module.AssetsPanel })));
const MyAssetsPanel = lazy(() => import('../components/MyAssetsPanel').then((module) => ({ default: module.MyAssetsPanel })));
const AccountsPanel = lazy(() => import('../components/AccountsPanel').then((module) => ({ default: module.AccountsPanel })));

const pagePaths: Record<Page, string> = {
  dashboard: '/',
  leads: '/leads',
  followups: '/follow-ups',
  analytics: '/analytics',
  agent: '/agent',
  quoteinvoice: '/quotations/invoices',
  'pending-quotes': '/quotations/pending',
  'pending-invoices': '/invoices/pending',
  'quotation-approvals': '/quotations/approvals',
  'report-issue': '/report-issue',
  'daily-reports': '/daily-reports',
  'dev-panel': '/developer',
  'manager-quotations': '/quotations/manager',
  hotels: '/hotels',
  itineraries: '/itineraries',
  'quick-summary': '/quick-summary',
  'lead-transfer': '/lead-transfer',
  'created-quotations': '/quotations',
  'admin-users': '/admin/users',
  'admin-dashboard': '/admin/dashboard',
  'git-history': '/git-history',
  tasks: '/tasks',
  attendance: '/attendance',
  'trip-expenses': '/trip-expenses',
  assets: '/company-assets',
  'my-assets': '/my-assets',
  accounts: '/accounts'
};

const pageForPath = (path: string, role?: string): Page => {
  const pathname = path.replace(/(.)\/+$/, '$1');
  if (pathname === '/dashboard') return 'dashboard';
  if (pathname === '/leads' || /^\/leads\/[^/]+$/.test(pathname)) return 'leads';
  if (pathname === '/quotations') {
    return role === 'admin' ? 'quoteinvoice' : role === 'manager' ? 'manager-quotations' : 'created-quotations';
  }
  const match = (Object.entries(pagePaths) as Array<[Page, string]>)
    .find(([, pagePath]) => pagePath === pathname);
  return match?.[0] || 'dashboard';
};

const leadIdFromPath = (pathname: string) => {
  const match = pathname.match(/^\/leads\/([^/]+)$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
};

export const App: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { darkMode } = useUIStore();
  const { leads, followUps, notifications, setLeads, setFollowUps, setNotifications, updateLead } = useDataStore();
  const followUpsQuery = useFollowUpsQuery();
  const notificationsQuery = useNotificationsQuery();

  const currentPage = pageForPath(location.pathname, user?.role);
  const selectedLeadId = leadIdFromPath(location.pathname);
  const setCurrentPage = useCallback((page: Page) => navigate(pagePaths[page], { replace: false }), [navigate]);
  const [loading, setLoading] = useState(true);
  const [agents, setAgents] = useState<any[]>([]);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);

  // Keep the current viewport stable when selecting leads so dialogs and forms stay visible.

  React.useEffect(() => {
    const leadId = selectedLead?.id;
    if (!leadId) return;

    let cancelled = false;

    const refreshSelectedLead = async () => {
      try {
        const response = await leadsAPI.getById(String(leadId));
        if (cancelled) return;
        setSelectedLead(response.data);
        updateLead(response.data);
      } catch (error) {
        console.error('Failed to hydrate selected lead from server:', error);
      }
    };

    void refreshSelectedLead();

    return () => {
      cancelled = true;
    };
  }, [selectedLead?.id]);

  React.useEffect(() => {
    const handleQuotationSaved = async (event: Event) => {
      const customEvent = event as CustomEvent<{ leadId?: string; lead?: Lead | null }>;
      const leadId = customEvent.detail?.leadId || customEvent.detail?.lead?.id || selectedLead?.id;
      const lead = customEvent.detail?.lead;
      if (!leadId && !lead) return;

      try {
        if (lead) {
          setSelectedLead(lead);
          updateLead(lead);
          return;
        }

        const response = await leadsAPI.getById(String(leadId));
        setSelectedLead(response.data);
        updateLead(response.data);
      } catch (error) {
        console.error('Failed to refresh lead after quotation save:', error);
      }
    };

    window.addEventListener('quote-request-saved', handleQuotationSaved as EventListener);
    window.addEventListener('lead-payment-pricing-updated', handleQuotationSaved as EventListener);

    return () => {
      window.removeEventListener('quote-request-saved', handleQuotationSaved as EventListener);
      window.removeEventListener('lead-payment-pricing-updated', handleQuotationSaved as EventListener);
    };
  }, [selectedLead?.id]);
  const [activeTaskDeadlineAlarm, setActiveTaskDeadlineAlarm] = useState<any | null>(null);
  const [completionFollowUp, setCompletionFollowUp] = useState<FollowUp | null>(null);
  const [completionActionPlan, setCompletionActionPlan] = useState('');
  const [completionRemarks, setCompletionRemarks] = useState('');
  const [savingFollowUpCompletion, setSavingFollowUpCompletion] = useState(false);
  const [selectedQuoteRequest, setSelectedQuoteRequest] = useState<QuoteRequest | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState('');
  const alarmAudioRef = useRef<HTMLAudioElement | null>(null);
  const alarmAudioContextRef = useRef<AudioContext | null>(null);
  const audioUnlockedRef = useRef(false);
  const handlePreviewGenerated = useCallback((dataUrl: string) => {
    setPreviewDataUrl(dataUrl);
  }, []);

  useEffect(() => {
    if (followUpsQuery.data?.data) {
      setFollowUps((followUpsQuery.data.data || []).map(normalizeFollowUp));
    }
  }, [followUpsQuery.data, setFollowUps]);

  useEffect(() => {
    if (notificationsQuery.data?.data) {
      setNotifications(notificationsQuery.data.data || []);
    }
  }, [notificationsQuery.data, setNotifications]);

  // Memoize leadData for quotation forms to prevent unnecessary re-renders
  const memoizedManagerQuotationLeadData = useMemo(() => {
    if (!selectedQuoteRequest) return null;
    return {
      clientName: selectedQuoteRequest.leadClientName,
      phone: selectedQuoteRequest.leadPhone,
      destination: selectedQuoteRequest.leadDestination,
      travelDates: selectedQuoteRequest.leadTravelDates,
      persons: selectedQuoteRequest.leadPersons,
      adults: selectedQuoteRequest.leadAdults,
      kids: selectedQuoteRequest.leadKids,
      seniors: selectedQuoteRequest.leadSeniors,
      address: '',
    };
  }, [
    selectedQuoteRequest?.leadClientName,
    selectedQuoteRequest?.leadPhone,
    selectedQuoteRequest?.leadDestination,
    selectedQuoteRequest?.leadTravelDates,
    selectedQuoteRequest?.leadPersons,
    selectedQuoteRequest?.leadAdults,
    selectedQuoteRequest?.leadKids,
    selectedQuoteRequest?.leadSeniors,
  ]);

  const stopAlarmAudio = () => {
    try {
      alarmAudioRef.current?.pause();
      if (alarmAudioRef.current) alarmAudioRef.current.currentTime = 0;
    } catch {
      // ignore audio cleanup errors
    }
  };

  const playBuzzerFallback = () => {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;

      if (!alarmAudioContextRef.current) {
        alarmAudioContextRef.current = new AudioContextClass();
      }

      const context = alarmAudioContextRef.current;
      if (context.state === 'suspended') {
        void context.resume();
      }

      const oscillator = context.createOscillator();
      const gainNode = context.createGain();
      oscillator.type = 'square';
      oscillator.frequency.value = 880;
      gainNode.gain.value = 0.0001;
      oscillator.connect(gainNode);
      gainNode.connect(context.destination);

      const now = context.currentTime;
      gainNode.gain.setValueAtTime(0.0001, now);
      gainNode.gain.exponentialRampToValueAtTime(0.12, now + 0.02);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);

      oscillator.start(now);
      oscillator.stop(now + 0.36);
    } catch (error) {
      console.warn('Alarm fallback buzzer failed', error);
    }
  };

  const primeAlarmAudio = () => {
    if (audioUnlockedRef.current) return;
    audioUnlockedRef.current = true;

    try {
      if (!alarmAudioRef.current) {
        alarmAudioRef.current = new Audio('/followup-alarm.wav');
        alarmAudioRef.current.loop = true;
        alarmAudioRef.current.volume = 1;
        alarmAudioRef.current.preload = 'auto';
        alarmAudioRef.current.load();
      }

      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass && !alarmAudioContextRef.current) {
        alarmAudioContextRef.current = new AudioContextClass();
      }
      void alarmAudioContextRef.current?.resume();
    } catch (error) {
      console.warn('Alarm audio prime failed', error);
    }
  };

  const dismissTaskDeadlineAlarm = async () => {
    if (!activeTaskDeadlineAlarm) return;
    stopAlarmAudio();
    setActiveTaskDeadlineAlarm(null);
    try {
      await notificationsAPI.markRead(activeTaskDeadlineAlarm.id);
    } catch (error) {
      console.error('Failed to mark task deadline alert as read:', error);
    }
  };

  const confirmCompleteFollowUp = async () => {
    if (!completionFollowUp || !completionActionPlan.trim() || savingFollowUpCompletion) return;

    setSavingFollowUpCompletion(true);
    try {
      if (completionActionPlan.trim() !== (completionFollowUp.actionPlan || '').trim()) {
        await followUpsAPI.saveActionPlan(completionFollowUp.id, completionActionPlan.trim());
      }
      await followUpsAPI.complete(completionFollowUp.id, completionRemarks);

      setFollowUps(followUps.map((item) => item.id === completionFollowUp.id
        ? { ...item, status: 'completed', actionPlan: completionActionPlan.trim(), completionNotes: completionRemarks }
        : item));
      setCompletionFollowUp(null);
      setCompletionActionPlan('');
      setCompletionRemarks('');
      window.dispatchEvent(new Event('followups-updated'));
    } catch (error) {
      console.error('Failed to complete follow-up:', error);
      alert('Failed to mark follow-up complete: ' + (error instanceof Error ? error.message : String(error)));
    } finally {
      setSavingFollowUpCompletion(false);
    }
  };

  const loadFollowUps = async () => {
    try {
      const response = await followUpsAPI.list();
      setFollowUps((response.data || []).map(normalizeFollowUp));
    } catch (error) {
      console.error('Failed to fetch follow-ups:', error);
    }
  };

  const refreshFollowUps = async () => {
    await loadFollowUps();
  };

  const refreshLeads = async () => {
    const response = await leadsAPI.list(50, undefined, 0);
    setLeads(response.data);
    await followUpsQuery.refetch();
  };

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  useEffect(() => {
    if (!user) {
      window.location.href = '/login';
      return;
    }

    const fetchLeads = async () => {
      try {
        const response = await leadsAPI.list(50, undefined, 0);
        setLeads(response.data);
        
        // Fetch agents for manager panel
        try {
          if (user?.role === 'admin' || user?.role === 'qa' || user?.role === 'manager') {
            const agentsResponse = await (adminAPI as any).getAgents();
            setAgents(Array.isArray(agentsResponse.data?.agents) ? agentsResponse.data.agents : []);
          }
        } catch (agentError) {
          console.error('Failed to load agents:', agentError);
        }
      } catch (error) {
        console.error('Failed to fetch leads:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchLeads();
  }, [user, setLeads]);


  useEffect(() => {
    if (!user || !Array.isArray(notifications)) return;
    const deadlineNotification = notifications.find((item: any) =>
      item.type === 'task_deadline_soon' && !item.is_read
    );
    setActiveTaskDeadlineAlarm(deadlineNotification || null);
  }, [notifications, user]);

  useEffect(() => {
    const handleFollowUpsUpdated = () => {
      void refreshLeads();
    };

    window.addEventListener('followups-updated', handleFollowUpsUpdated);
    return () => window.removeEventListener('followups-updated', handleFollowUpsUpdated);
  }, []);

  useEffect(() => {
    const handleUnlock = () => primeAlarmAudio();
    window.addEventListener('pointerdown', handleUnlock, { once: true });
    window.addEventListener('keydown', handleUnlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
    };
  }, []);

  const { isCRMMuted } = useUIStore();

  useEffect(() => {
    if (!activeTaskDeadlineAlarm) {
      stopAlarmAudio();
      return;
    }

    if (isCRMMuted) {
      // Don't play audio if muted
      return () => {
        stopAlarmAudio();
      };
    }

    primeAlarmAudio();

    if (!alarmAudioRef.current || activeTaskDeadlineAlarm) {
      alarmAudioRef.current = new Audio('/task-deadline-alarm.mp3');
      alarmAudioRef.current.loop = true;
      alarmAudioRef.current.volume = 1;
      alarmAudioRef.current.preload = 'auto';
      alarmAudioRef.current.load();
    }

    void alarmAudioRef.current.play().catch((error) => {
      console.warn('Alarm playback failed until next user interaction', error);
      if (!isCRMMuted) {
        playBuzzerFallback();
      }
    });

    return () => {
      stopAlarmAudio();
    };
  }, [activeTaskDeadlineAlarm, isCRMMuted]);

  useEffect(() => {
    const showSuccess = (message: string) => {
      setSuccessToast(message);
      window.setTimeout(() => setSuccessToast(''), 3200);
    };
    const handleQuoteSaved = () => showSuccess('Quotation saved successfully');
    const handleLeadSaved = (event: Event) => {
      const updated = Boolean((event as CustomEvent<{ updated?: boolean }>).detail?.updated);
      showSuccess(updated ? 'Lead updated successfully' : 'New lead added to your pipeline');
    };
    const handlePricingUpdated = () => showSuccess('Payment pricing updated');
    const handleFollowUpUpdated = () => showSuccess('Follow-up marked complete');
    window.addEventListener('quote-request-saved', handleQuoteSaved);
    window.addEventListener('lead-saved', handleLeadSaved);
    window.addEventListener('lead-payment-pricing-updated', handlePricingUpdated);
    window.addEventListener('followups-updated', handleFollowUpUpdated);
    return () => {
      window.removeEventListener('quote-request-saved', handleQuoteSaved);
      window.removeEventListener('lead-saved', handleLeadSaved);
      window.removeEventListener('lead-payment-pricing-updated', handlePricingUpdated);
      window.removeEventListener('followups-updated', handleFollowUpUpdated);
    };
  }, []);

  const overdueFollowUps = useMemo(() => {
    const now = Date.now();
    return followUps.filter((item) => {
      if (item.status === 'completed' || item.status === 'canceled') return false;
      const due = new Date(item.dueDate).getTime();
      const snoozedUntil = item.snoozedUntil ? new Date(item.snoozedUntil).getTime() : 0;
      return Number.isFinite(due) && due < now && snoozedUntil <= now;
    });
  }, [followUps]);

  const snoozeOverdueFollowUps = async (duration: '15m' | '1h' | 'tomorrow') => {
    const ids = overdueFollowUps.map((item) => String(item.id));
    if (ids.length === 0) return;
    try {
      const response = await followUpsAPI.snooze(ids, duration);
      const snoozedUntil = response.data.snoozedUntil;
      setFollowUps(followUps.map((item) => ids.includes(String(item.id))
        ? { ...item, snoozedUntil }
        : item));
    } catch (error) {
      console.error('Failed to snooze overdue follow-ups:', error);
      alert('Unable to snooze follow-ups. Please try again.');
    }
  };

  const normalizedRole = String(user?.role || '').toLowerCase().replace(/\s+/g, '_');
  const isCreativeRole = ['content_creator', 'video_editor'].includes(normalizedRole);
  const isTaskAssignee = ['agent', 'software_engineer'].includes(normalizedRole);
  const isAdminLike = normalizedRole === 'admin' || normalizedRole === 'qa' || normalizedRole === 'quality_assurance';

  const navItems = isCreativeRole
    ? [
        { label: 'Workspace', href: 'dashboard', icon: '🎬' },
        { label: 'My Tasks', href: 'dashboard', icon: '✅' },
        { label: 'Attendance', href: 'attendance', icon: '📅' },
        { label: 'My Assets', href: 'my-assets', icon: '💻' },
        { label: 'Itineraries', href: 'itineraries', icon: '🗺️' },
        { label: 'Report Issue', href: 'report-issue', icon: '🐞' }
      ]
    : [
        { label: 'Dashboard', href: 'dashboard', icon: '📊' },
        { label: 'Leads', href: 'leads', icon: '🧾' },
        { label: 'Follow-ups', href: 'followups', icon: '🕒' },
        { label: 'Report Issue', href: 'report-issue', icon: '🐞' },
        ...(isTaskAssignee ? [{ label: 'My Tasks', href: 'tasks', icon: '✅' }] : []),
        ...(isAdminLike ? [{ label: 'Users & Roles', href: 'admin-users', icon: '👥' }] : []),
        { label: 'Attendance', href: 'attendance', icon: '📅' },
        user?.role === 'admin' ? { label: 'Assets', href: 'assets', icon: '💻' } : { label: 'My Assets', href: 'my-assets', icon: '💻' },
        ...(isAdminLike ? [{ label: 'Task Management', href: 'tasks', icon: '✅' }] : []),
        ...(isAdminLike ? [{ label: 'Daily Reports', href: 'daily-reports', icon: '📑' }] : []),
        ...(user?.role === 'admin' ? [{ label: 'Quotes & Invoices', href: 'quoteinvoice', icon: '🧾' }] : []),
        ...(user?.role === 'admin' ? [{ label: 'Pending Quotes', href: 'pending-quotes', icon: '📝' }] : []),
        ...(user?.role === 'admin' ? [{ label: 'Pending Invoices', href: 'pending-invoices', icon: '🧾' }] : []),
        ...(user?.role === 'admin' ? [{ label: 'Quotation Approvals', href: 'quotation-approvals', icon: '✅' }] : []),
        ...(user?.role === 'admin' ? [{ label: 'Trip Expenses', href: 'trip-expenses', icon: '💰' }, { label: 'Accounts', href: 'accounts', icon: '📒' }] : []),
        ...(user?.role === 'manager' ? [{ label: 'Manager Quotations', href: 'manager-quotations', icon: '📝' }] : []),
        ...(user?.role === 'manager' ? [{ label: 'Quick Summary', href: 'quick-summary', icon: '📋' }] : []),
        ...(isAdminLike || user?.role === 'manager' ? [{ label: 'Transfer Leads', href: 'lead-transfer', icon: '🔄' }] : []),
        ...(isAdminLike || user?.role === 'manager' ? [{ label: 'Hotel Directory', href: 'hotels', icon: '🏨' }] : []),
        { label: 'Agent Panel', href: 'agent', icon: '🧭' },
        ...(user?.role === 'agent' ? [{ label: 'Pending Quotes', href: 'pending-quotes', icon: '📝' }] : []),
        ...(user?.role === 'agent' ? [{ label: 'Created Quotations', href: 'created-quotations', icon: '💾' }] : []),
        { label: 'Itineraries', href: 'itineraries', icon: '🗺️' },
        ...(isAdminLike ? [{ label: 'Developer Panel', href: 'dev-panel', icon: '🛠️' }] : []),
        ...(isAdminLike ? [{ label: 'Git History', href: 'git-history', icon: '🧾' }] : []),
        { label: 'Analytics', href: 'analytics', icon: '📈' }
      ];

  if (!user) return null;

  if (loading) {
    return (
      <div className="flex justify-center items-center h-screen">
        <Spinner size="lg" />
      </div>
    );
  }

  return (
    <div className={darkMode ? 'dark' : ''}>
      <div className="app-shell">
        <Navbar onNotificationClick={async (notification) => {
          try {
            if (notification?.type === 'asset_claim' || notification?.type === 'asset_claim_answer') {
              setCurrentPage(notification.type === 'asset_claim' ? 'assets' : 'my-assets');
              return;
            }

            if (notification?.type === 'quote_saved' && notification.payload?.requestId) {
              const requestId = notification.payload.requestId;
              try {
                const res = await quoteRequestsAPI.getById(requestId);
                setSelectedQuoteRequest(res.data || { id: requestId } as any);
              } catch (err) {
                setSelectedQuoteRequest({ id: requestId, leadId: notification.payload?.leadId, requestType: notification.payload?.requestType } as any);
              }
              setCurrentPage('created-quotations');
              return;
            }

            if (notification?.type === 'quote_request' && notification.payload?.requestId) {
              const requestId = notification.payload.requestId;
              try {
                const res = await quoteRequestsAPI.getById(requestId);
                setSelectedQuoteRequest(res.data || null);
              } catch (err) {
                setSelectedQuoteRequest({ id: requestId, leadId: notification.payload.leadId, requestType: notification.payload.requestType } as any);
              }
              setCurrentPage('pending-quotes');
              return;
            }
          } catch (e) {
            console.error('Notification click handler error', e);
          }
        }} />
        <div className="flex flex-1 min-h-0">
          <Sidebar
            navItems={navItems}
            currentPath={currentPage}
            onNavigate={(path) => {
              // debug navigation
              // eslint-disable-next-line no-console
              console.log('Navigate to', path);
              setCurrentPage(path as Page);
            }}
          />

          {/* Main Content */}
          <main className="app-main flex-1 p-6 md:mt-0 ml-0 md:ml-0">
            <Suspense fallback={<div className="flex min-h-64 items-center justify-center"><Spinner size="lg" /></div>}>
              <div key={currentPage} className="page-enter">
            {(isAdminLike || user?.role === 'agent') && (
              <div className="mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-3 w-full sm:w-auto">
                  <input
                    placeholder="Search quotations by client, phone, or quote #"
                    aria-label="Search quotations"
                    id="quick-quote-search"
                    className="border rounded px-3 py-2 w-full sm:w-[420px]"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const q = (e.target as HTMLInputElement).value.trim();
                        if (!q) return;
                        setCurrentPage('pending-quotes');
                        // let pending page render, then focus search
                        setTimeout(() => window.dispatchEvent(new CustomEvent('focus-quote-search', { detail: { query: q } })), 150);
                      }
                    }}
                  />
                  <button
                    className="btn-secondary px-3 py-2"
                    onClick={() => {
                      setCurrentPage('pending-quotes');
                      setTimeout(() => window.dispatchEvent(new CustomEvent('jump-to-quote-section', { detail: 'pending' })), 100);
                    }}
                  >
                    Pending
                  </button>
                  <button
                    className="btn-secondary px-3 py-2"
                    onClick={() => {
                      setCurrentPage('pending-quotes');
                      setTimeout(() => window.dispatchEvent(new CustomEvent('jump-to-quote-section', { detail: 'saved' })), 100);
                    }}
                  >
                    Saved
                  </button>
                  <button
                    className="btn-secondary px-3 py-2"
                    onClick={() => {
                      setCurrentPage('pending-invoices');
                    }}
                  >
                    Pending Invoices
                  </button>
                </div>
                <div />
              </div>
            )}
            {currentPage === 'dashboard' && (
              <div className="space-y-6">
                {isCreativeRole ? (
                  <CreativeWorkPanel />
                ) : (
                  <>
                    <section className="app-page-heading">
                      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                        <div>
                          <h1 className="text-3xl font-bold">Dashboard</h1>
                          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                            Your sales performance, pipeline health, and task summary all in one place.
                          </p>
                        </div>
                      </div>
                    </section>
                    {selectedLead && selectedLead.status === 'canceled' && selectedLead.canceledReason && (
                      <div>
                        <p className="text-sm text-slate-600 dark:text-slate-400">Canceled Reason</p>
                        <p className="text-sm text-rose-700 dark:text-rose-200">{selectedLead.canceledReason}</p>
                      </div>
                    )}
                    <section className="grid grid-cols-1 gap-6">
                      <Dashboard onNavigate={(page: 'leads' | 'followups' | 'analytics') => setCurrentPage(page)} />
                    </section>
                    {(isAdminLike || user?.role === 'manager') && (
                      <>
                        <section>
                          <AdminRevenueDashboard />
                        </section>
                        <section>
                          <AnalyticsDashboard isAdmin={isAdminLike} showAgentTargetsOnly={user?.role === 'manager'} />
                        </section>
                      </>
                    )}
                  </>
                )}
              </div>
            )}
            {currentPage === 'report-issue' && (
              <ReportIssuePage />
            )}

            {currentPage === 'daily-reports' && isAdminLike && (
              <div className="space-y-6">
                <div className="premium-page-header">
                  <p>📊 Performance Reporting</p>
                  <h1>Daily Reports</h1>
                  <p className="subtitle">Track daily performance metrics, agent productivity, and team reports</p>
                </div>
                <section className="premium-section">
                  <DailyReportsPage />
                </section>
              </div>
            )}

            {currentPage === 'dev-panel' && isAdminLike && (
              <div className="space-y-6">
                <div className="premium-page-header">
                  <p>🛠️ System Administration</p>
                  <h1>Developer Panel</h1>
                  <p className="subtitle">System diagnostics, API testing, and development tools</p>
                </div>
                <section className="premium-section">
                  <DeveloperPanel />
                </section>
              </div>
            )}

            {currentPage === 'git-history' && isAdminLike && (
              <GitHistoryPanel />
            )}

            {currentPage === 'leads' && (
              <LeadsPage
                leads={leads}
                followUps={followUps}
                onRefreshLeads={refreshLeads}
                onRefreshFollowUps={refreshFollowUps}
                selectedLeadId={selectedLeadId}
                onNavigateToLead={(leadId) => navigate(`/leads/${encodeURIComponent(leadId)}`)}
                onCloseLeadDetail={() => navigate('/leads')}
              />
            )}

            {currentPage === 'agent' && (
              <div className="space-y-6">
                <div className="premium-page-header">
                  <p>🧭 Agent Hub</p>
                  <h1>Agent Panel</h1>
                  <p className="subtitle">Personal dashboard, leads, quotations, and performance metrics</p>
                </div>
                <section className="premium-section">
                  <AgentPanel />
                </section>
              </div>
            )}

            {currentPage === 'created-quotations' && user?.role === 'agent' && (
              <div>
                <h1 className="text-3xl font-bold mb-4">Created Quotations</h1>
                {selectedQuoteRequest ? (
                  <div>
                    <Button variant="secondary" onClick={() => { setPreviewDataUrl(null); setSelectedQuoteRequest(null); }} className="mb-4">← Back to Created</Button>

                    <div className="grid grid-cols-3 gap-6 min-h-[60vh] w-full">
                      <aside className="col-span-1 border rounded bg-white dark:bg-slate-800 p-4 overflow-y-auto min-w-0">
                        <h3 className="font-semibold mb-4 text-sm">Lead Details</h3>
                        <div className="space-y-3 text-sm">
                          <div className="bg-slate-50 dark:bg-slate-900 p-2 rounded">
                            <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">CLIENT INFO</p>
                            <div className="mt-2 space-y-2">
                              <div>
                                <p className="text-xs text-slate-500">Name</p>
                                <p className="font-medium">{selectedQuoteRequest.leadClientName || '—'}</p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Phone</p>
                                <p className="font-medium">{selectedQuoteRequest.leadPhone || '—'}</p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Request Type</p>
                                <p className="font-medium text-xs">{selectedQuoteRequest.requestType}</p>
                              </div>
                            </div>
                          </div>
                        </div>
                      </aside>

                      <main className="col-span-1 overflow-y-auto border rounded bg-white dark:bg-slate-800 p-4 min-w-0">
                        <QuoteInvoicePage
                          key={selectedQuoteRequest.id}
                          leadId={selectedQuoteRequest.leadId}
                          requestId={selectedQuoteRequest.id}
                          requestType={selectedQuoteRequest.requestType}
                          requestStatus={selectedQuoteRequest.status as any}
                          initialDocumentData={selectedQuoteRequest.documentData}
                          initialQuotationNumber={selectedQuoteRequest.quotationNumber}
                          viewOnly={true}
                          generatePreviewOnMount
                          onPreviewGenerated={handlePreviewGenerated}
                          hidePreview={true}
                        />
                      </main>

                      <aside className="col-span-1 border rounded bg-white dark:bg-slate-800 p-4 flex flex-col overflow-hidden min-w-0">
                        <h3 className="font-semibold mb-3 text-base">Preview</h3>
                        <div className="flex-1 overflow-auto flex items-center justify-center bg-slate-50 dark:bg-slate-900 rounded mb-3">
                          {previewDataUrl ? (
                            <img src={previewDataUrl} alt="Quotation preview" className="max-h-full object-contain rounded" style={{ width: 'auto', maxWidth: '240px', maxHeight: '100%' }} />
                          ) : (
                            <div className="text-sm text-slate-500">Generating preview…</div>
                          )}
                        </div>
                        <div className="flex flex-col gap-2">
                          <button className="btn-secondary text-sm py-2 px-3" onClick={() => window.dispatchEvent(new Event('generate-quote-preview'))}>Regenerate</button>
                          {previewDataUrl && (
                            <a className="btn-primary text-center text-sm py-2 px-3 rounded" href={previewDataUrl} download={`${selectedQuoteRequest.requestType || 'quotation'}-preview.jpeg`}>Download JPEG</a>
                          )}
                        </div>
                      </aside>
                    </div>
                  </div>
                ) : (
                  <CreatedQuotesPanel onOpen={(r) => { setSelectedQuoteRequest(r); }} />
                )}
              </div>
            )}

            {currentPage === 'itineraries' && (
              <div className="space-y-6">
                <div className="premium-page-header">
                  <p>🗺️ Trip Planning</p>
                  <h1>Itineraries</h1>
                  <p className="subtitle">Create and manage travel itineraries for your clients</p>
                </div>
                <section className="premium-section">
                  <ItinerariesPanel />
                </section>
              </div>
            )}

            {currentPage === 'followups' && (
              <div className="space-y-6">
                <div className="premium-page-header">
                  <p>✅ Task Management</p>
                  <h1>Follow-ups & Reminders</h1>
                  <p className="subtitle">Track and manage all follow-up tasks with intelligent scheduling and status monitoring</p>
                  <div className="premium-stats-row">
                    <div className="premium-stat-card">
                      <strong>📋</strong>
                      <small>Active Tasks</small>
                    </div>
                    <div className="premium-stat-card">
                      <strong>⏰</strong>
                      <small>Due Today</small>
                    </div>
                    <div className="premium-stat-card">
                      <strong>🎯</strong>
                      <small>Completion Rate</small>
                    </div>
                  </div>
                </div>
                <section className="premium-section">
                  <TaskDashboard leads={leads} />
                </section>
              </div>
            )}

            {currentPage === 'analytics' && (
              <div className="space-y-6">
                <div className="premium-page-header">
                  <p>📈 Performance Analytics</p>
                  <h1>Analytics & Insights</h1>
                  <p className="subtitle">Real-time pipeline trends, agent performance metrics, and revenue forecasting</p>
                </div>
                <section className="premium-section">
                  <AnalyticsDashboard isAdmin={isAdminLike} showAgentTargetsOnly={user.role === 'manager'} />
                </section>
              </div>
            )}

            {currentPage === 'pending-quotes' && ['admin', 'manager', 'agent'].includes(user?.role || '') && (
              <div className="space-y-6">
                <div className="premium-page-header">
                  <p>📊 Quote Management</p>
                  <h1>Pending Quotations</h1>
                  <p className="subtitle">Review quotation requests from clients and agents</p>
                </div>
                <div className="premium-section">
                {selectedQuoteRequest ? (
                  <div>
                    <Button 
                      variant="secondary" 
                      onClick={() => { setPreviewDataUrl(null); setSelectedQuoteRequest(null); }}
                      className="mb-4"
                    >
                      ← Back to Pending Requests
                    </Button>

                    <div className="grid grid-cols-3 gap-6 min-h-[80vh] w-full" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '24px' }}>
                      {/* Left: Lead Details */}
                      <aside className="col-span-1 border rounded bg-white dark:bg-slate-800 p-4 overflow-y-auto min-w-0" style={{ minWidth: 0 }}>
                        <h3 className="font-semibold mb-4 text-sm">Lead Details</h3>
                        <div className="space-y-3 text-sm">
                          <div className="bg-slate-50 dark:bg-slate-900 p-2 rounded">
                            <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">CLIENT INFO</p>
                            <div className="mt-2 space-y-2">
                              <div>
                                <p className="text-xs text-slate-500">Name</p>
                                <p className="font-medium">{selectedQuoteRequest.leadClientName || '—'}</p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Phone</p>
                                <p className="font-medium">{selectedQuoteRequest.leadPhone || '—'}</p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Email</p>
                                <p className="font-medium text-blue-600 break-all text-xs">{selectedQuoteRequest.leadEmail || '—'}</p>
                              </div>
                            </div>
                          </div>

                          {(selectedQuoteRequest.requestedByName || selectedQuoteRequest.requestedBy) && (
                            <div className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-700 p-2 rounded">
                              <p className="text-xs text-blue-800 dark:text-blue-300 font-semibold">Requested By Agent</p>
                              <p className="text-xs text-blue-900 dark:text-blue-200 mt-1">{selectedQuoteRequest.requestedByName || selectedQuoteRequest.requestedBy || '—'}</p>
                            </div>
                          )}

                          <div className="bg-slate-50 dark:bg-slate-900 p-2 rounded">
                            <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">TRIP DETAILS</p>
                            <div className="mt-2 space-y-2">
                              <div>
                                <p className="text-xs text-slate-500">Destination</p>
                                <p className="font-medium">{Array.isArray(selectedQuoteRequest.leadDestinations) ? selectedQuoteRequest.leadDestinations.join(', ') : selectedQuoteRequest.leadDestination || '—'}</p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Travel Date</p>
                                <p className="font-medium text-xs">{typeof selectedQuoteRequest.leadTravelDates === 'string' ? selectedQuoteRequest.leadTravelDates : selectedQuoteRequest.leadTravelDates?.from && selectedQuoteRequest.leadTravelDates?.to ? `${selectedQuoteRequest.leadTravelDates.from} - ${selectedQuoteRequest.leadTravelDates.to}` : '—'}</p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Persons</p>
                                <p className="font-medium">{selectedQuoteRequest.leadPersons || '—'}</p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Budget</p>
                                <p className="font-medium">Rs. {selectedQuoteRequest.leadBudget?.toLocaleString() || '—'}</p>
                              </div>
                            </div>
                          </div>

                          {(selectedQuoteRequest.leadRemarks || selectedQuoteRequest.leadAgentRemarks || selectedQuoteRequest.leadSpecialRequests || selectedQuoteRequest.leadTourType || selectedQuoteRequest.leadSource || selectedQuoteRequest.leadStatus || selectedQuoteRequest.leadLeadOutcome || selectedQuoteRequest.leadIslamabadStay || selectedQuoteRequest.leadAdults != null || selectedQuoteRequest.leadKids != null || selectedQuoteRequest.leadSeniors != null) && (
                            <div className="bg-slate-50 dark:bg-slate-900 p-2 rounded">
                              <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">PREFERENCES & DETAILS</p>
                              <div className="mt-2 space-y-2">
                                {selectedQuoteRequest.leadTourType && (
                                  <div>
                                    <p className="text-xs text-slate-500">Tour Type</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadTourType}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadSource && (
                                  <div>
                                    <p className="text-xs text-slate-500">Source</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadSource}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadStatus && (
                                  <div>
                                    <p className="text-xs text-slate-500">Lead Status</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadStatus}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadLeadOutcome && (
                                  <div>
                                    <p className="text-xs text-slate-500">Lead Outcome</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadLeadOutcome}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadIslamabadStay && (
                                  <div>
                                    <p className="text-xs text-slate-500">Islamabad Stay</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadIslamabadStay}</p>
                                  </div>
                                )}
                                {(selectedQuoteRequest.leadAdults != null || selectedQuoteRequest.leadKids != null || selectedQuoteRequest.leadSeniors != null) && (
                                  <div>
                                    <p className="text-xs text-slate-500">Party Composition</p>
                                    <p className="font-medium text-xs">
                                      {selectedQuoteRequest.leadAdults ?? 0} adults
                                      {selectedQuoteRequest.leadKids != null ? `, ${selectedQuoteRequest.leadKids} kids` : ''}
                                      {selectedQuoteRequest.leadSeniors != null ? `, ${selectedQuoteRequest.leadSeniors} seniors` : ''}
                                    </p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadSpecialRequests && (
                                  <div>
                                    <p className="text-xs text-slate-500">Special Requests</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadSpecialRequests}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadAgentRemarks && (
                                  <div className="border-t border-slate-300 dark:border-slate-600 pt-2">
                                    <p className="text-xs text-yellow-700 dark:text-yellow-300 font-semibold">Agent Remarks</p>
                                    <p className="text-xs text-yellow-900 dark:text-yellow-200 mt-1">{selectedQuoteRequest.leadAgentRemarks}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadRemarks && (
                                  <div className="border-t border-slate-300 dark:border-slate-600 pt-2">
                                    <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">Lead Notes</p>
                                    <p className="text-xs text-slate-800 dark:text-slate-200 mt-1">{selectedQuoteRequest.leadRemarks}</p>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </aside>

                      {/* Middle: Quotation Form */}
                      <main className="col-span-1 overflow-y-auto border rounded bg-white dark:bg-slate-800 p-4 min-w-0" style={{ minWidth: 0 }}>
                        <QuoteInvoicePage
                          key={selectedQuoteRequest.id}
                          leadId={selectedQuoteRequest.leadId}
                          embedded={true}
                          leadData={memoizedManagerQuotationLeadData}
                          requestId={selectedQuoteRequest.id}
                          requestType={selectedQuoteRequest.requestType}
                          requestStatus={selectedQuoteRequest.status as any}
                          initialDocumentData={selectedQuoteRequest.documentData}
                          initialQuotationNumber={selectedQuoteRequest.quotationNumber}
                          onSaved={() => {
                            setSelectedQuoteRequest(null);
                            setCurrentPage('pending-quotes');
                          }}
                          onClose={() => setSelectedQuoteRequest(null)}
                          viewOnly={user?.role === 'agent'}
                          generatePreviewOnMount
                          onPreviewGenerated={handlePreviewGenerated}
                          hidePreview={true}
                        />
                      </main>

                      {/* Right: Preview */}
                      <aside className="col-span-1 border rounded bg-white dark:bg-slate-800 p-4 flex flex-col overflow-hidden min-w-0" style={{ minWidth: 0 }}>
                        <h3 className="font-semibold mb-3 text-base flex-shrink-0">Preview</h3>
                        <div className="flex-1 overflow-auto flex items-center justify-center bg-slate-50 dark:bg-slate-900 rounded mb-3">
                          {previewDataUrl ? (
                            <img
                              src={previewDataUrl}
                              alt="Quotation preview"
                              className="max-h-full object-contain rounded"
                              style={{ width: 'auto', maxWidth: '240px', maxHeight: '100%' }}
                            />
                          ) : (
                            <div className="text-sm text-slate-500">Generating preview…</div>
                          )}
                        </div>
                        <div className="flex flex-col gap-2 flex-shrink-0">
                          <button className="btn-secondary text-sm py-2 px-3" onClick={() => window.dispatchEvent(new Event('generate-quote-preview'))}>Regenerate</button>
                          {previewDataUrl && (
                            <a className="btn-primary text-center text-sm py-2 px-3 rounded" href={previewDataUrl} download={`${selectedQuoteRequest.requestType || 'quotation'}-preview.jpeg`}>Download JPEG</a>
                          )}
                        </div>
                      </aside>
                    </div>
                  </div>
                ) : (
                  <PendingQuotesPanel onSelectRequest={(request) => {
                    setSelectedQuoteRequest(request);
                  }} />
                )}
                </div>
              </div>
            )}

            {currentPage === 'pending-invoices' && ['admin', 'manager'].includes(user?.role || '') && (
              <div className="space-y-6">
                <div className="premium-page-header">
                  <p>📄 Invoice Management</p>
                  <h1>Pending Invoices</h1>
                  <p className="subtitle">Review and process invoices pending approval</p>
                </div>
                <div className="premium-section">
                {selectedQuoteRequest ? (
                  <div>
                    <Button 
                      variant="secondary" 
                      onClick={() => { setPreviewDataUrl(null); setSelectedQuoteRequest(null); }}
                      className="mb-4"
                    >
                      ← Back to Pending Invoices
                    </Button>

                    <div className="grid grid-cols-1 xl:grid-cols-[360px_minmax(0,1.5fr)_360px] gap-6 w-full">
                      {/* Left: Lead Details */}
                      <aside className="col-span-1 border rounded bg-white dark:bg-slate-800 p-4 overflow-y-auto min-w-0" style={{ minWidth: 0 }}>
                        <h3 className="font-semibold mb-4 text-sm">Agent Given Details</h3>
                        <div className="space-y-3 text-sm">
                          <div className="bg-slate-50 dark:bg-slate-900 p-2 rounded">
                            <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">CLIENT INFO</p>
                            <div className="mt-2 space-y-2">
                              <div>
                                <p className="text-xs text-slate-500">Name</p>
                                <p className="font-medium">{selectedQuoteRequest.leadClientName || '—'}</p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Phone</p>
                                <p className="font-medium">{selectedQuoteRequest.leadPhone || '—'}</p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Email</p>
                                <p className="font-medium text-blue-600 break-all text-xs">{selectedQuoteRequest.leadEmail || '—'}</p>
                              </div>
                            </div>
                          </div>

                          {(selectedQuoteRequest.requestedByName || selectedQuoteRequest.requestedBy) && (
                            <div className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-700 p-2 rounded">
                              <p className="text-xs text-blue-800 dark:text-blue-300 font-semibold">Requested By Agent</p>
                              <p className="text-xs text-blue-900 dark:text-blue-200 mt-1">{selectedQuoteRequest.requestedByName || selectedQuoteRequest.requestedBy || '—'}</p>
                            </div>
                          )}

                          <div className="bg-slate-50 dark:bg-slate-900 p-2 rounded">
                            <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">TRIP DETAILS</p>
                            <div className="mt-2 space-y-2">
                              <div>
                                <p className="text-xs text-slate-500">Destination</p>
                                <p className="font-medium">{Array.isArray(selectedQuoteRequest.leadDestinations) ? selectedQuoteRequest.leadDestinations.join(', ') : selectedQuoteRequest.leadDestination || '—'}</p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Travel Date</p>
                                <p className="font-medium text-xs">{typeof selectedQuoteRequest.leadTravelDates === 'string' ? selectedQuoteRequest.leadTravelDates : selectedQuoteRequest.leadTravelDates?.from && selectedQuoteRequest.leadTravelDates?.to ? `${selectedQuoteRequest.leadTravelDates.from} - ${selectedQuoteRequest.leadTravelDates.to}` : '—'}</p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Persons</p>
                                <p className="font-medium">{selectedQuoteRequest.leadPersons || '—'}</p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Budget</p>
                                <p className="font-medium">Rs. {selectedQuoteRequest.leadBudget?.toLocaleString() || '—'}</p>
                              </div>
                            </div>
                          </div>

                          {(selectedQuoteRequest.leadRemarks || selectedQuoteRequest.leadAgentRemarks || selectedQuoteRequest.leadSpecialRequests || selectedQuoteRequest.leadTourType || selectedQuoteRequest.leadSource || selectedQuoteRequest.leadStatus || selectedQuoteRequest.leadLeadOutcome || selectedQuoteRequest.leadIslamabadStay || selectedQuoteRequest.leadAdults != null || selectedQuoteRequest.leadKids != null || selectedQuoteRequest.leadSeniors != null) && (
                            <div className="bg-slate-50 dark:bg-slate-900 p-2 rounded">
                              <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">PREFERENCES & DETAILS</p>
                              <div className="mt-2 space-y-2">
                                {selectedQuoteRequest.leadTourType && (
                                  <div>
                                    <p className="text-xs text-slate-500">Tour Type</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadTourType}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadSource && (
                                  <div>
                                    <p className="text-xs text-slate-500">Source</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadSource}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadStatus && (
                                  <div>
                                    <p className="text-xs text-slate-500">Lead Status</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadStatus}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadLeadOutcome && (
                                  <div>
                                    <p className="text-xs text-slate-500">Lead Outcome</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadLeadOutcome}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadIslamabadStay && (
                                  <div>
                                    <p className="text-xs text-slate-500">Islamabad Stay</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadIslamabadStay}</p>
                                  </div>
                                )}
                                {(selectedQuoteRequest.leadAdults != null || selectedQuoteRequest.leadKids != null || selectedQuoteRequest.leadSeniors != null) && (
                                  <div>
                                    <p className="text-xs text-slate-500">Party Composition</p>
                                    <p className="font-medium text-xs">
                                      {selectedQuoteRequest.leadAdults ?? 0} adults
                                      {selectedQuoteRequest.leadKids != null ? `, ${selectedQuoteRequest.leadKids} kids` : ''}
                                      {selectedQuoteRequest.leadSeniors != null ? `, ${selectedQuoteRequest.leadSeniors} seniors` : ''}
                                    </p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadSpecialRequests && (
                                  <div>
                                    <p className="text-xs text-slate-500">Special Requests</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadSpecialRequests}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadAgentRemarks && (
                                  <div className="border-t border-slate-300 dark:border-slate-600 pt-2">
                                    <p className="text-xs text-yellow-700 dark:text-yellow-300 font-semibold">Agent Remarks</p>
                                    <p className="text-xs text-yellow-900 dark:text-yellow-200 mt-1">{selectedQuoteRequest.leadAgentRemarks}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadRemarks && (
                                  <div className="border-t border-slate-300 dark:border-slate-600 pt-2">
                                    <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">Lead Notes</p>
                                    <p className="text-xs text-slate-800 dark:text-slate-200 mt-1">{selectedQuoteRequest.leadRemarks}</p>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </aside>

                      {/* Middle: Invoice Form */}
                      <main className="col-span-1 overflow-y-auto border rounded bg-white dark:bg-slate-800 p-4 min-w-0" style={{ minWidth: 0 }}>
                        <div style={{ minWidth: '0', overflowX: 'auto', padding: '0' }}>
                          <InvoicePage
                            hidePreview
                            generatePreviewOnMount
                            onPreviewGenerated={handlePreviewGenerated}
                            leadId={selectedQuoteRequest?.leadId}
                            requestId={selectedQuoteRequest?.id}
                            requestType={selectedQuoteRequest?.requestType as 'invoice' | 'quotation'}
                            initialDocumentData={selectedQuoteRequest?.documentData}
                            onSaved={() => {
                              setSelectedQuoteRequest(null);
                              window.dispatchEvent(new Event('quote-request-saved'));
                            }}
                          />
                        </div>
                      </main>

                      {/* Right: Invoice Preview */}
                      <aside className="col-span-1 border rounded bg-white dark:bg-slate-800 p-4 flex flex-col overflow-hidden min-w-0" style={{ minWidth: 0 }}>
                        <h3 className="font-semibold mb-3 text-base flex-shrink-0">Invoice Preview</h3>
                        <div className="flex-1 overflow-auto flex items-center justify-center bg-slate-50 dark:bg-slate-900 rounded mb-3">
                          {previewDataUrl ? (
                            <img
                              src={previewDataUrl}
                              alt="Invoice preview"
                              className="max-h-full object-contain rounded"
                              style={{ width: 'auto', maxWidth: '100%', maxHeight: '100%' }}
                            />
                          ) : (
                            <div className="text-sm text-slate-500">Generating preview…</div>
                          )}
                        </div>
                        <div className="flex flex-col gap-2 flex-shrink-0">
                          <button
                            className="btn-secondary text-sm py-2 px-3"
                            onClick={() => window.dispatchEvent(new Event('generate-invoice-preview'))}
                          >
                            Regenerate Preview
                          </button>
                          {previewDataUrl && (
                            <a
                              className="btn-primary text-center text-sm py-2 px-3 rounded"
                              href={previewDataUrl}
                              download={`invoice-preview.jpeg`}
                            >
                              Download Preview
                            </a>
                          )}
                        </div>
                      </aside>
                    </div>
                  </div>
                ) : (
                  <PendingQuotesPanel onSelectRequest={(request) => {
                    setSelectedQuoteRequest(request);
                  }} defaultRequestType="invoice" />
                )}
                </div>
              </div>
            )}

            {currentPage === 'quotation-approvals' && user?.role === 'admin' && (
              <AdminQuotationApprovalsPage 
                selectedRequest={selectedQuoteRequest}
                onSelectRequest={(request: QuoteRequest | null) => setSelectedQuoteRequest(request)}
                onRequestUpdated={() => {
                  setSelectedQuoteRequest(null);
                  // Refresh the list by reloading
                  window.dispatchEvent(new Event('quotation-approvals-updated'));
                }}
              />
            )}

            {currentPage === 'quoteinvoice' && user?.role === 'admin' && (
              <div className="space-y-6">
                <div className="premium-page-header">
                  <p>🪪 Commercial Documents</p>
                  <h1>Quotes & Invoices</h1>
                  <p className="subtitle">Create and manage quotations and invoices for clients</p>
                </div>
                <section className="premium-section">
                  <QuoteInvoicePage />
                </section>
              </div>
            )}
            {currentPage === 'quoteinvoice' && user?.role !== 'admin' && (
              <div className="space-y-6">
                <section className="card">
                  <h1 className="text-3xl font-bold">Access Denied</h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400">You do not have permission to view quotes and invoices.</p>
                </section>
              </div>
            )}

            {currentPage === 'manager-quotations' && user?.role === 'manager' && (
              <div className="space-y-6">
                {selectedQuoteRequest ? (
                  <div>
                    <Button 
                      variant="secondary" 
                      onClick={() => { setPreviewDataUrl(null); setSelectedQuoteRequest(null); }}
                      className="mb-4"
                    >
                      ← Back to Quotations
                    </Button>

                    <div className="grid grid-cols-3 gap-6 w-full" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '24px', height: 'calc(100vh - 200px)', maxHeight: 'calc(100vh - 200px)' }}>
                      {/* Left: Lead Details */}
                      <aside className="col-span-1 border rounded bg-white dark:bg-slate-800 p-4 overflow-y-auto min-w-0" style={{ minWidth: 0, overflow: 'auto' }}>
                        <h3 className="font-semibold mb-4 text-sm">Agent Lead Details</h3>
                        <div className="space-y-3 text-sm">
                          <div className="bg-slate-50 dark:bg-slate-900 p-2 rounded">
                            <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">CLIENT INFO</p>
                            <div className="mt-2 space-y-2">
                              <div>
                                <p className="text-xs text-slate-500">Name</p>
                                <p className="font-medium">{selectedQuoteRequest.leadClientName || '—'}</p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Phone</p>
                                <p className="font-medium">{selectedQuoteRequest.leadPhone || '—'}</p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Email</p>
                                <p className="font-medium text-blue-600 break-all text-xs">{selectedQuoteRequest.leadEmail || '—'}</p>
                              </div>
                            </div>
                          </div>

                          {(selectedQuoteRequest.requestedByName || selectedQuoteRequest.requestedBy) && (
                            <div className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-700 p-2 rounded">
                              <p className="text-xs text-blue-800 dark:text-blue-300 font-semibold">Requested By Agent</p>
                              <p className="text-xs text-blue-900 dark:text-blue-200 mt-1">{selectedQuoteRequest.requestedByName || selectedQuoteRequest.requestedBy || '—'}</p>
                            </div>
                          )}

                          <div className="bg-slate-50 dark:bg-slate-900 p-2 rounded">
                            <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">TRIP DETAILS</p>
                            <div className="mt-2 space-y-2">
                              <div>
                                <p className="text-xs text-slate-500">Destination</p>
                                <p className="font-medium">
                                  {Array.isArray(selectedQuoteRequest.leadDestinations)
                                    ? selectedQuoteRequest.leadDestinations.join(', ')
                                    : selectedQuoteRequest.leadDestination || '—'}
                                </p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Travel Date</p>
                                <p className="font-medium text-xs">
                                  {typeof selectedQuoteRequest.leadTravelDates === 'string'
                                    ? selectedQuoteRequest.leadTravelDates
                                    : selectedQuoteRequest.leadTravelDates?.from && selectedQuoteRequest.leadTravelDates?.to
                                    ? `${selectedQuoteRequest.leadTravelDates.from} - ${selectedQuoteRequest.leadTravelDates.to}`
                                    : '—'}
                                </p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Persons</p>
                                <p className="font-medium">{selectedQuoteRequest.leadPersons || '—'}</p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Budget</p>
                                <p className="font-medium">Rs. {selectedQuoteRequest.leadBudget?.toLocaleString() || '—'}</p>
                              </div>
                            </div>
                          </div>

                          {(selectedQuoteRequest.leadRemarks || selectedQuoteRequest.leadAgentRemarks || selectedQuoteRequest.leadSpecialRequests || selectedQuoteRequest.leadTourType || selectedQuoteRequest.leadSource || selectedQuoteRequest.leadStatus || selectedQuoteRequest.leadLeadOutcome || selectedQuoteRequest.leadIslamabadStay || selectedQuoteRequest.leadAdults != null || selectedQuoteRequest.leadKids != null || selectedQuoteRequest.leadSeniors != null) && (
                            <div className="bg-slate-50 dark:bg-slate-900 p-2 rounded">
                              <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">PREFERENCES & DETAILS</p>
                              <div className="mt-2 space-y-2">
                                {selectedQuoteRequest.leadTourType && (
                                  <div>
                                    <p className="text-xs text-slate-500">Tour Type</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadTourType}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadSource && (
                                  <div>
                                    <p className="text-xs text-slate-500">Source</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadSource}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadStatus && (
                                  <div>
                                    <p className="text-xs text-slate-500">Lead Status</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadStatus}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadLeadOutcome && (
                                  <div>
                                    <p className="text-xs text-slate-500">Lead Outcome</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadLeadOutcome}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadIslamabadStay && (
                                  <div>
                                    <p className="text-xs text-slate-500">Islamabad Stay</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadIslamabadStay}</p>
                                  </div>
                                )}
                                {(selectedQuoteRequest.leadAdults != null || selectedQuoteRequest.leadKids != null || selectedQuoteRequest.leadSeniors != null) && (
                                  <div>
                                    <p className="text-xs text-slate-500">Party Composition</p>
                                    <p className="font-medium text-xs">
                                      {selectedQuoteRequest.leadAdults ?? 0} adults
                                      {selectedQuoteRequest.leadKids != null ? `, ${selectedQuoteRequest.leadKids} kids` : ''}
                                      {selectedQuoteRequest.leadSeniors != null ? `, ${selectedQuoteRequest.leadSeniors} seniors` : ''}
                                    </p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadSpecialRequests && (
                                  <div>
                                    <p className="text-xs text-slate-500">Special Requests</p>
                                    <p className="font-medium text-xs">{selectedQuoteRequest.leadSpecialRequests}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadAgentRemarks && (
                                  <div className="border-t border-slate-300 dark:border-slate-600 pt-2">
                                    <p className="text-xs text-yellow-700 dark:text-yellow-300 font-semibold">Agent Remarks</p>
                                    <p className="text-xs text-yellow-900 dark:text-yellow-200 mt-1">{selectedQuoteRequest.leadAgentRemarks}</p>
                                  </div>
                                )}
                                {selectedQuoteRequest.leadRemarks && (
                                  <div className="border-t border-slate-300 dark:border-slate-600 pt-2">
                                    <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">Lead Notes</p>
                                    <p className="text-xs text-slate-800 dark:text-slate-200 mt-1">{selectedQuoteRequest.leadRemarks}</p>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </aside>

                      {/* Middle: Quotation Form */}
                      <main className="col-span-1 border rounded bg-white dark:bg-slate-800 p-4 min-w-0 overflow-hidden flex flex-col" style={{ minWidth: 0, display: 'flex', flexDirection: 'column', height: '100%', maxHeight: 'calc(100vh - 8rem)' }}>
                        <div className="flex-1 overflow-y-auto pr-2">
                          <QuoteInvoicePage
                            key={selectedQuoteRequest.id}
                            leadId={selectedQuoteRequest.leadId}
                            embedded={true}
                            leadData={memoizedManagerQuotationLeadData}
                            requestId={selectedQuoteRequest.id}
                            requestType={selectedQuoteRequest.requestType}
                            requestStatus={selectedQuoteRequest.status as any}
                            initialDocumentData={selectedQuoteRequest.documentData}
                            initialQuotationNumber={selectedQuoteRequest.quotationNumber}
                            onSaved={() => {
                              setSelectedQuoteRequest(null);
                              setCurrentPage('manager-quotations');
                            }}
                            onClose={() => setSelectedQuoteRequest(null)}
                            viewOnly={false}
                            generatePreviewOnMount
                            onPreviewGenerated={handlePreviewGenerated}
                            hidePreview={true}
                          />
                        </div>
                      </main>

                      {/* Right: Preview */}
                      <aside className="col-span-1 border rounded bg-white dark:bg-slate-800 p-4 flex flex-col overflow-hidden min-w-0" style={{ minWidth: 0 }}>
                        <h3 className="font-semibold mb-3 text-base flex-shrink-0">Preview</h3>
                        <div className="flex-1 overflow-auto flex items-center justify-center bg-slate-50 dark:bg-slate-900 rounded mb-3">
                          {previewDataUrl ? (
                            <img
                              src={previewDataUrl}
                              alt="Quotation preview"
                              className="max-h-full object-contain rounded"
                              style={{ width: 'auto', maxWidth: '240px', maxHeight: '100%' }}
                            />
                          ) : (
                            <div className="text-sm text-slate-500">Generating preview…</div>
                          )}
                        </div>
                        <div className="flex flex-col gap-2 flex-shrink-0">
                          <button className="btn-secondary text-sm py-2 px-3" onClick={() => window.dispatchEvent(new Event('generate-quote-preview'))}>Regenerate</button>
                          {previewDataUrl && (
                            <a className="btn-primary text-center text-sm py-2 px-3 rounded" href={previewDataUrl} download={`${selectedQuoteRequest.requestType || 'quotation'}-preview.jpeg`}>Download JPEG</a>
                          )}
                        </div>
                      </aside>
                    </div>
                  </div>
                ) : (
                  <ManagerQuotationsPanel onSelectRequest={(request) => {
                    setSelectedQuoteRequest(request);
                  }} />
                )}
              </div>
            )}

            {currentPage === 'quick-summary' && user?.role === 'manager' && (
              <QuickSummary agents={agents} />
            )}

            {currentPage === 'lead-transfer' && (isAdminLike || user?.role === 'manager') && (
              <div className="space-y-6">
                <div className="premium-page-header">
                  <p>🔄 Lead Distribution</p>
                  <h1>Transfer Leads</h1>
                  <p className="subtitle">Reassign leads between team members and manage lead ownership</p>
                </div>
                <section className="premium-section">
                  <LeadTransferPanel />
                </section>
              </div>
            )}

            {currentPage === 'hotels' && (isAdminLike || user?.role === 'manager') && (
              <div className="space-y-6">
                <div className="premium-page-header">
                  <p>🏨 Accommodation Management</p>
                  <h1>Hotel Directory</h1>
                  <p className="subtitle">Browse, manage, and track hotel partnerships and bookings</p>
                </div>
                <section className="premium-section">
                  <HotelsPanel />
                </section>
              </div>
            )}

            {currentPage === 'admin-users' && isAdminLike && (
              <div className="space-y-6">
                <div className="premium-page-header">
                  <p>👥 Team Management</p>
                  <h1>Users & Roles</h1>
                  <p className="subtitle">Create and manage user accounts, assign roles, and configure permissions</p>
                </div>
                <section className="premium-section">
                  <AdminPage />
                </section>
              </div>
            )}

            {currentPage === 'trip-expenses' && user?.role === 'admin' && (
              <TripExpensesPanel />
            )}

            {currentPage === 'accounts' && user?.role === 'admin' && (
              <div className="space-y-6">
                <div className="premium-page-header">
                  <h1>Accounts</h1>
                  <p className="subtitle">Income statement, balance sheet and cash flow</p>
                </div>
                <section className="premium-section">
                  <AccountsPanel onOpenLead={(id) => navigate(`/leads/${id}`)} onOpenPage={setCurrentPage} />
                </section>
              </div>
            )}

            {currentPage === 'my-assets' && (
              <div className="space-y-6">
                <div className="premium-page-header">
                  <h1>My Assets</h1>
                  <p className="subtitle">Company items that are with you</p>
                </div>
                <section className="premium-section">
                  <MyAssetsPanel />
                </section>
              </div>
            )}

            {currentPage === 'assets' && user?.role === 'admin' && (
              <div className="space-y-6">
                <div className="premium-page-header">
                  <h1>Assets</h1>
                  <p className="subtitle">Company assets and which employee has them</p>
                </div>
                <section className="premium-section">
                  <AssetsPanel />
                </section>
              </div>
            )}

            {currentPage === 'attendance' && (
              <div className="space-y-6">
                <div className="premium-page-header">
                  <p>📅 Workforce Management</p>
                  <h1>Attendance Tracking</h1>
                  <p className="subtitle">{isAdminLike ? 'Mark and monitor team attendance, generate attendance reports' : 'View your attendance history'}</p>
                </div>
                <section className="premium-section">
                  <AttendancePage canManageAttendance={isAdminLike} />
                </section>
              </div>
            )}

            {currentPage === 'tasks' && (isAdminLike || isTaskAssignee || normalizedRole === 'manager' || normalizedRole === 'sales_manager') && (
              <CreativeWorkPanel />
            )}

            {currentPage === 'admin-dashboard' && isAdminLike && (
              <div className="space-y-6">
                <section className="card">
                  <h1 className="text-3xl font-bold">Admin Dashboard</h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    Revenue trends, system administration, and user management
                  </p>
                </section>

                <AdminRevenueDashboard />

                <div className="grid grid-cols-2 gap-4">
                  <button
                    onClick={() => setCurrentPage('admin-users')}
                    className="card hover:bg-blue-50 dark:hover:bg-blue-950/20 cursor-pointer transition"
                  >
                    <h3 className="font-semibold mb-2">👥 User & Role Management</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      Create users, assign roles, manage permissions
                    </p>
                  </button>
                </div>
              </div>
            )}

            </div>
            </Suspense>
            {successToast && (
              <div className="toast-success fixed right-5 top-20 z-[60] flex items-center gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm font-semibold text-emerald-800">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">✓</span>
                {successToast}
              </div>
            )}
            {overdueFollowUps.length > 0 && user?.role === 'agent' && (
              <aside
                className="fixed bottom-4 right-4 z-50 w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-amber-300 bg-white p-4 shadow-xl dark:border-amber-700 dark:bg-slate-900"
                aria-label="Overdue follow-up alert"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">Overdue follow-ups</p>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                      {overdueFollowUps.length} need attention
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {overdueFollowUps[0].title}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="text-sm font-medium text-blue-700 underline dark:text-blue-300"
                    onClick={() => setCurrentPage('followups')}
                  >
                    View
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="rounded-md bg-slate-100 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700" onClick={() => void snoozeOverdueFollowUps('15m')}>Snooze 15 min</button>
                  <button type="button" className="rounded-md bg-slate-100 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700" onClick={() => void snoozeOverdueFollowUps('1h')}>Snooze 1 hour</button>
                  <button type="button" className="rounded-md bg-slate-100 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700" onClick={() => void snoozeOverdueFollowUps('tomorrow')}>Snooze until tomorrow</button>
                </div>
              </aside>
            )}
            {completionFollowUp && user?.role === 'agent' && (
              <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
                <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
                  <h3 className="text-xl font-bold">Complete Follow-up</h3>
                  <p className="mb-4 mt-1 text-sm text-slate-500 dark:text-slate-400">
                    Add an action plan before completing this follow-up.
                  </p>
                  <div className="space-y-4">
                    <div>
                      <label className="mb-2 block text-sm font-medium" htmlFor="follow-up-completion-action-plan">
                        Action Plan (required)
                      </label>
                      <textarea
                        id="follow-up-completion-action-plan"
                        className="w-full rounded-lg border border-slate-300 p-3 dark:border-slate-600 dark:bg-slate-800 dark:text-white"
                        rows={4}
                        value={completionActionPlan}
                        onChange={(event) => setCompletionActionPlan(event.target.value)}
                        placeholder="Describe the action taken or next steps..."
                        required
                      />
                    </div>
                    <div>
                      <label className="mb-2 block text-sm font-medium" htmlFor="follow-up-completion-remarks">
                        Completion Notes (optional)
                      </label>
                      <textarea
                        id="follow-up-completion-remarks"
                        className="w-full rounded-lg border border-slate-300 p-3 dark:border-slate-600 dark:bg-slate-800 dark:text-white"
                        rows={3}
                        value={completionRemarks}
                        onChange={(event) => setCompletionRemarks(event.target.value)}
                        placeholder="Add any notes about the conversation..."
                      />
                    </div>
                  </div>
                  <div className="mt-6 flex justify-end gap-2">
                    <Button
                      variant="secondary"
                      disabled={savingFollowUpCompletion}
                      onClick={() => {
                        stopAlarmAudio();
                        setActiveTaskDeadlineAlarm(null);
                        setCompletionFollowUp(null);
                        setCompletionActionPlan('');
                        setCompletionRemarks('');
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="primary"
                      disabled={!completionActionPlan.trim() || savingFollowUpCompletion}
                      onClick={() => { void confirmCompleteFollowUp(); }}
                    >
                      {savingFollowUpCompletion ? 'Saving...' : 'Save and Mark Complete'}
                    </Button>
                  </div>
                </div>
              </div>
            )}
            {activeTaskDeadlineAlarm && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
                <div className="w-full max-w-lg animate-pulse rounded-2xl border-2 border-amber-500 bg-white p-5 shadow-2xl dark:bg-slate-900">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold uppercase tracking-wide text-amber-600">Task deadline alert</p>
                      <h3 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">Deadline coming up</h3>
                      <p className="mt-3 text-slate-700 dark:text-slate-200">
                        <strong>{activeTaskDeadlineAlarm.payload?.assigned_to_name || 'Team member'}</strong> has a task due soon.
                      </p>
                      <p className="mt-2 font-semibold text-slate-900 dark:text-white">
                        {activeTaskDeadlineAlarm.payload?.task_title || 'Assigned task'}
                      </p>
                      <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                        Deadline: {activeTaskDeadlineAlarm.payload?.deadline_label || formatKarachiDateTime(activeTaskDeadlineAlarm.payload?.deadline)}
                      </p>
                    </div>
                    <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">30 min alert</span>
                  </div>
                  <div className="mt-5 flex justify-end gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => useUIStore.setState({ isCRMMuted: !isCRMMuted })}
                    >
                      {isCRMMuted ? '🔇 Unmute' : '🔊 Mute'}
                    </Button>
                    <Button variant="primary" onClick={() => { void dismissTaskDeadlineAlarm(); }}>
                      Acknowledge
                    </Button>
                  </div>
                  <div className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                    {isCRMMuted ? 'CRM is muted.' : 'The alert sound will continue until you acknowledge this deadline.'}
                  </div>
                </div>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
};

export default App;
