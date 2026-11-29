import { useState } from 'react';
import { apiRequest } from '../lib/api';
import { Notice, PasswordFields, Wordmark } from '../components';

function Shell({ eyebrow = 'Sign in', title, lead, children }) {
  return (
    <div className="flex min-h-screen flex-col bg-alt font-sans text-fg">
      <header className="mx-auto flex min-h-[4rem] w-full max-w-content items-center px-5">
        <Wordmark />
      </header>
      <main className="flex flex-1 items-start justify-center px-5 pb-16 pt-6 sm:items-center sm:pt-0">
        <div className="tile w-full max-w-md">
          <div className="eyebrow mb-3">{eyebrow}</div>
          <h2 className="text-fg">{title}</h2>
          {lead && <p className="mt-2 text-[0.9375rem] text-muted">{lead}</p>}
          <div className="mt-6">{children}</div>
        </div>
      </main>
    </div>
  );
}

const textLink = 'link-btn mx-auto block text-[0.9375rem] text-muted hover:text-fg';

export function LoginView({ onLogin, notice, demoMode }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(notice ? { type: 'warning', message: notice } : null);

  const submitLogin = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      onLogin(await apiRequest('/auth/login', { method: 'POST', body: { email, password } }));
    } catch (err) {
      setMessage({ type: 'error', message: err.message });
      setBusy(false);
    }
  };

  const submitForgot = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const data = await apiRequest('/auth/forgot', { method: 'POST', body: { email } });
      setMessage({ type: 'success', message: data.message });
    } catch (err) {
      setMessage({ type: 'error', message: err.message });
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'forgot') {
    return (
      <Shell eyebrow="Forgot password" title="Reset your password" lead="We'll email you a link that works for 1 hour.">
        <form onSubmit={submitForgot} className="space-y-5">
          <Notice notice={message} />
          <div>
            <label className="label" htmlFor="email">Work email</label>
            <input id="email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required autoFocus />
          </div>
          <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? 'Sending…' : 'Email me a reset link'}</button>
          <button type="button" className={textLink} onClick={() => { setMode('login'); setMessage(null); }}>
            ← Back to sign in
          </button>
        </form>
      </Shell>
    );
  }

  return (
    <Shell title="Welcome back" lead="Sign in with your IXS work email.">
      <form onSubmit={submitLogin} className="space-y-5">
        <Notice notice={message} />
        <div>
          <label className="label" htmlFor="email">Work email</label>
          <input id="email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required autoFocus />
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <input id="password" type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </div>
        <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <button type="button" className={textLink} onClick={() => { setMode('forgot'); setMessage(null); }}>
          Forgot password?
        </button>
        {demoMode && (
          <p className="text-center text-[0.8125rem] text-muted">
            Local demo: admin@example.com, ceo@example.com, employee@example.com — password <code>password123</code>
          </p>
        )}
      </form>
    </Shell>
  );
}

export function ResetPasswordView({ token, onDone }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [done, setDone] = useState(false);

  return (
    <Shell eyebrow="Account set-up" title="Choose your password" lead="At least 10 characters. You'll use it with your work email to sign in.">
      <div className="space-y-5">
        {!done && <Notice notice={message} />}
        {done ? (
          // IXS success pattern: the form is replaced by an ink confirmation panel.
          <div className="panel-ink">
            <div className="eyebrow dot mb-3">Password set</div>
            <h3>You're all set.</h3>
            <p className="mt-2 text-[0.9375rem]">{message?.message || 'You can now sign in.'}</p>
            <button type="button" className="btn-primary mt-6 w-full" onClick={onDone}>Go to sign in</button>
          </div>
        ) : (
          <PasswordFields
            requireCurrent={false}
            busy={busy}
            submitLabel="Set password"
            onSubmit={async ({ new_password }) => {
              setBusy(true);
              setMessage(null);
              try {
                const data = await apiRequest('/auth/reset', { method: 'POST', body: { token, new_password } });
                setMessage({ type: 'success', message: data.message });
                setDone(true);
                return true;
              } catch (err) {
                setMessage({ type: 'error', message: err.message });
                return false;
              } finally {
                setBusy(false);
              }
            }}
          />
        )}
      </div>
    </Shell>
  );
}

export function ForcePasswordChange({ api, user, onChanged, onLogout }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  return (
    <Shell eyebrow="First sign-in" title={`Welcome, ${user.name}`} lead="Please choose your own password to continue.">
      <div className="space-y-5">
        <Notice notice={message} />
        <PasswordFields
          busy={busy}
          submitLabel="Set password and continue"
          onSubmit={async (body) => {
            setBusy(true);
            setMessage(null);
            try {
              onChanged(await api('/auth/password', { method: 'POST', body }));
              return true;
            } catch (err) {
              setMessage({ type: 'error', message: err.message });
              return false;
            } finally {
              setBusy(false);
            }
          }}
        />
        <button type="button" className={textLink} onClick={() => onLogout()}>Sign out</button>
      </div>
    </Shell>
  );
}

export function SetupRequired() {
  return (
    <Shell eyebrow="Setup" title="Almost there">
      <Notice notice={{ type: 'warning', message: 'The database is not connected yet. In Vercel, open Storage, connect a Postgres (Neon) database to this project, run the setup SQL, then redeploy.' }} />
    </Shell>
  );
}
