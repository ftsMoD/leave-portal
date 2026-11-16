import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest, createApi, loadSession, saveSession } from './lib/api';
import { Modal, Notice, PasswordFields, ROLE_LABELS, Wordmark } from './components';
import { ForcePasswordChange, LoginView, ResetPasswordView, SetupRequired } from './views/AuthViews';
import MyLeave from './views/MyLeave';
import Approvals from './views/Approvals';
import MyTeam from './views/MyTeam';
import Reports from './views/Reports';
import Staff from './views/Staff';

const TABS = {
  user: ['mine'],
  approver: ['approvals', 'team', 'mine'],
  admin: ['approvals', 'reports', 'staff', 'mine'],
};
const TAB_LABELS = { approvals: 'Approvals', team: 'My team', reports: 'Reports', staff: 'Staff', mine: 'My leave' };
const PAGE_TITLES = { approvals: 'Approvals', team: 'My team', reports: 'Reports', staff: 'Staff & automation', mine: 'My leave' };

const Banner = ({ tone, children }) => (
  <div className="border-b border-line bg-alt px-5 py-2.5 text-center text-[0.9375rem] text-fg">
    <span className="inline-flex items-center gap-2">
      <span aria-hidden="true" className="h-2 w-2 flex-none rounded-full" style={{ background: `var(${tone})` }} />
      {children}
    </span>
  </div>
);

// Sticky 64px bar: transparent at the top, frosted with a hairline once scrolled.
function Header({ user, onPassword, onLogout }) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return (
    <header
      className={`sticky top-0 z-20 border-b transition-colors ${scrolled ? 'border-line backdrop-blur-[12px]' : 'border-transparent'}`}
      style={scrolled ? { background: 'var(--site-nav-frost)' } : undefined}
    >
      <div className="mx-auto flex min-h-[4rem] max-w-content flex-wrap items-center justify-between gap-3 px-5 py-2">
        <Wordmark />
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <span className="hidden items-center gap-2 text-[0.9375rem] sm:inline-flex">
            <span className="font-medium">{user.name}</span>
            <span className="chip">{ROLE_LABELS[user.role]}</span>
          </span>
          <button type="button" onClick={onPassword} className="link-btn text-[0.9375rem]">Change password</button>
          <button type="button" onClick={onLogout} className="btn-secondary btn-sm">Log out</button>
        </div>
      </div>
    </header>
  );
}


// Deep links from emails: ?view=approvals&request=12, ?view=mine, ?reset=<token>
function readUrl() {
  const p = new URLSearchParams(window.location.search);
  return { view: p.get('view'), request: Number(p.get('request')) || null, reset: p.get('reset') };
}
const clearUrl = () => window.history.replaceState(null, '', window.location.pathname);

function ChangePasswordModal({ api, onChanged, onClose }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  return (
    <Modal title="Change password" onClose={onClose}>
      <div className="space-y-3">
        <Notice notice={notice} />
        <PasswordFields
          busy={busy}
          onSubmit={async (body) => {
            setBusy(true);
            try {
              onChanged(await api('/auth/password', { method: 'POST', body }));
              setNotice({ type: 'success', message: 'Password updated.' });
              return true;
            } catch (err) {
              setNotice({ type: 'error', message: err.message });
              return false;
            } finally {
              setBusy(false);
            }
          }}
        />
      </div>
    </Modal>
  );
}

export default function App() {
  const [link] = useState(readUrl);
  const [resetToken, setResetToken] = useState(link.reset);
  const [session, setSession] = useState(loadSession);
  const [health, setHealth] = useState(null);
  const [tab, setTab] = useState(null);
  const [highlightId, setHighlightId] = useState(link.request);
  const [pendingCount, setPendingCount] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [logoutNotice, setLogoutNotice] = useState('');

  useEffect(() => {
    apiRequest('/health').then(setHealth).catch(() => setHealth({ database: 'unknown' }));
    if (link.reset || link.view) clearUrl();
  }, [link]);

  const handleLogout = useCallback((reason) => {
    saveSession(null);
    setSession(null);
    setTab(null);
    setPendingCount(0);
    setShowPassword(false);
    setLogoutNotice(typeof reason === 'string' ? reason : '');
  }, []);

  const updateSession = useCallback((next) => {
    saveSession(next);
    setSession(next);
  }, []);

  const api = useMemo(() => createApi(session?.token, handleLogout), [session?.token, handleLogout]);
  const user = session?.user;
  const tabs = user ? TABS[user.role] || TABS.user : [];
  const activeTab = tab && tabs.includes(tab) ? tab : (link.view && tabs.includes(link.view === 'mine' ? 'mine' : link.view) ? link.view : tabs[0]);

  // Validate stored session; pick up role/name changes made by HR.
  useEffect(() => {
    if (!session?.token) return;
    api('/auth/me')
      .then(({ user: fresh }) => {
        if (JSON.stringify(fresh) !== JSON.stringify(session.user)) updateSession({ ...session, user: fresh });
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.token]);

  // Approval badge for approvers/admins, refreshed every minute.
  useEffect(() => {
    if (!user || user.must_change_password || !['approver', 'admin'].includes(user.role)) return undefined;
    const refresh = () => api('/requests?scope=approvals&status=Pending').then((r) => setPendingCount(r.length)).catch(() => {});
    refresh();
    const t = setInterval(refresh, 60_000);
    return () => clearInterval(t);
  }, [api, user]);

  const closePassword = useCallback(() => setShowPassword(false), []);

  if (resetToken) return <ResetPasswordView token={resetToken} onDone={() => setResetToken(null)} />;
  if (health?.database === 'missing') return <SetupRequired />;
  if (!session?.token) {
    return (
      <LoginView
        key={logoutNotice}
        notice={logoutNotice}
        demoMode={health?.database === 'pglite'}
        onLogin={({ token, user: u }) => { setLogoutNotice(''); updateSession({ token, user: u }); }}
      />
    );
  }
  if (user.must_change_password) {
    return <ForcePasswordChange api={api} user={user} onLogout={handleLogout} onChanged={({ token, user: u }) => updateSession({ token, user: u })} />;
  }

  const baseYear = health?.year || new Date().getFullYear();

  return (
    <div className="min-h-screen bg-page font-sans text-fg">
      {health?.database === 'pglite' && (
        <Banner tone="--site-warning">Local demo database: data resets when the dev server restarts.</Banner>
      )}
      {user.role === 'admin' && health && !health.email && (
        <Banner tone="--site-info">Email is off: SMTP settings are not configured yet. Requests still work, but nobody gets notifications, set-up emails or reminders.</Banner>
      )}
      <Header user={user} onPassword={() => setShowPassword(true)} onLogout={() => handleLogout()} />

      <main className="mx-auto max-w-content px-5 pb-20 pt-8 sm:pt-12">
        <div className="mb-8">
          <div className="eyebrow mb-3">IXS Leave Portal</div>
          <h1>{PAGE_TITLES[activeTab]}</h1>
        </div>
        {tabs.length > 1 && (
          <nav className="mb-8 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Sections">
            {tabs.map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={activeTab === t}
                onClick={() => { setTab(t); setHighlightId(null); }}
                className={activeTab === t ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}
              >
                {TAB_LABELS[t]}
                {t === 'approvals' && pendingCount > 0 && (
                  <span className="tabular-nums opacity-80" aria-label={`${pendingCount} pending`}>· {pendingCount}</span>
                )}
              </button>
            ))}
          </nav>
        )}

        {activeTab === 'approvals' && <Approvals api={api} user={user} highlightId={highlightId} onPendingCount={setPendingCount} />}
        {activeTab === 'team' && <MyTeam api={api} baseYear={baseYear} />}
        {activeTab === 'reports' && <Reports api={api} baseYear={baseYear} />}
        {activeTab === 'staff' && <Staff api={api} user={user} baseYear={baseYear} emailEnabled={Boolean(health?.email && health?.app_url)} />}
        {activeTab === 'mine' && <MyLeave api={api} baseYear={baseYear} />}
      </main>

      {showPassword && <ChangePasswordModal api={api} onClose={closePassword} onChanged={({ token, user: u }) => updateSession({ token, user: u })} />}
    </div>
  );
}
