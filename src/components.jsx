import { useEffect, useRef, useState } from 'react';
import { formatRange } from './lib/dates';

export const ROLE_LABELS = { user: 'User', approver: 'Approver', admin: 'Administrator' };

// IXS status rule: colour only as a dot or chip border, never a coloured fill.
const STATUS_STYLES = {
  Approved: 'chip chip-live',
  Rejected: 'chip chip-danger',
  Cancelled: 'chip chip-muted',
  Pending: 'chip chip-warning',
};

export function StatusBadge({ status }) {
  return <span className={STATUS_STYLES[status] || STATUS_STYLES.Pending}>{status}</span>;
}

const TONE_VAR = { error: '--site-danger', warning: '--site-warning', success: '--site-live', info: '--site-info' };

// Surface panel; status colour lives only in the dot and the left rule.
export function Notice({ notice, onDismiss }) {
  if (!notice) return null;
  const tone = `var(${TONE_VAR[notice.type] || '--site-border-strong'})`;
  return (
    <div
      role={notice.type === 'error' ? 'alert' : 'status'}
      className="flex items-start justify-between gap-3 border border-line bg-surface px-4 py-3 text-[0.9375rem] text-fg"
      style={{ borderLeft: `3px solid ${tone}` }}
    >
      <span className="flex items-start gap-2.5">
        <span aria-hidden="true" className="mt-[0.5rem] h-2 w-2 flex-none rounded-full" style={{ background: tone }} />
        <span>{notice.message}</span>
      </span>
      {onDismiss && <button type="button" onClick={onDismiss} className="shrink-0 text-muted hover:text-fg" aria-label="Dismiss">✕</button>}
    </div>
  );
}

// Floating result message, visible wherever the user has scrolled.
// Success/warning messages fade after 7s; errors stay until dismissed.
export function Toast({ notice, onDismiss }) {
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  useEffect(() => {
    if (!notice || notice.type === 'error') return undefined;
    const t = setTimeout(() => dismiss.current?.(), 7000);
    return () => clearTimeout(t);
  }, [notice]);
  if (!notice) return null;
  return (
    <div className="fixed inset-x-4 bottom-4 z-40 shadow-lg sm:left-auto sm:right-6 sm:w-[26rem]">
      <Notice notice={notice} onDismiss={onDismiss} />
    </div>
  );
}

// Adds a warning when the server reports the notification email failed.
export function resultNotice(data, fallback) {
  const message = data?.message || fallback;
  if (data?.email === false) return { type: 'warning', message: `${message} The email notification could not be sent.` };
  return { type: 'success', message };
}

// Text wordmark. Swap in the official IXS SVG (ask Ray) at public/ixs-logo.svg when available.
export function Wordmark() {
  return (
    <span className="inline-flex items-baseline gap-3">
      <span className="font-serif text-[1.625rem] font-medium leading-none tracking-tight">IXS</span>
      <span className="eyebrow">Leave Portal</span>
    </span>
  );
}

export const EmptyState = ({ children }) => <p className="py-8 text-center text-[0.9375rem] text-muted">{children}</p>;
export const Spinner = () => <p className="py-8 text-center text-[0.9375rem] text-muted">Loading…</p>;

// Section heading inside a card: serif title with an optional label above and muted note below.
export function SectionHead({ eyebrow, title, note, children }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        {eyebrow && <div className="eyebrow mb-2">{eyebrow}</div>}
        <h2 className="text-fg">{title}</h2>
        {note && <p className="mt-1 text-[0.9375rem] text-muted">{note}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Modal({ title, onClose, children, wide = false }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.querySelector('input, select, textarea, button')?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-30 flex items-start justify-center overflow-y-auto bg-scrim p-4 sm:items-center" onMouseDown={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        className={`tile my-8 w-full ${wide ? 'max-w-2xl' : 'max-w-md'} shadow-lg`}
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <h2 className="text-fg">{title}</h2>
          <button type="button" onClick={onClose} className="pt-1 text-muted hover:text-fg" aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function YearSelect({ value, onChange, baseYear, id = 'year' }) {
  const years = [baseYear - 1, baseYear, baseYear + 1];
  return (
    <select id={id} aria-label="Year" className="input w-auto" value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {years.map((y) => <option key={y} value={y}>{y}</option>)}
    </select>
  );
}

export function DownloadButton({ api, path, children, onError }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn-secondary btn-sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try { await api.download(path); } catch (err) { onError?.(err.message); } finally { setBusy(false); }
      }}
    >
      {busy ? 'Preparing…' : `${children} CSV`}
    </button>
  );
}

export const leaveLabel = (r) => (r.details ? `${r.leave_type} — ${r.details}` : r.leave_type);

const TH = 'py-2.5 pr-3';
const TD = 'py-3 pr-3 align-top';

export function RequestTable({ rows, showEmployee = false, showManager = false, highlightId, actions, empty = 'No requests to show.' }) {
  if (!rows) return <Spinner />;
  if (!rows.length) return <EmptyState>{empty}</EmptyState>;
  return (
    <div className="relative -mx-[var(--tile-pad)] overflow-x-auto px-[var(--tile-pad)]">
      <table className="w-full min-w-[720px] border-collapse text-left">
        <thead>
          <tr className="border-b">
            {showEmployee && <th className={TH}>Employee</th>}
            {showManager && <th className={TH}>Line manager</th>}
            <th className={TH}>Leave</th>
            <th className={TH}>Dates</th>
            <th className={TH}>Days</th>
            <th className={TH}>Reason</th>
            <th className={TH}>Status</th>
            {actions && <th className="py-2.5"><span className="sr-only">Actions</span></th>}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) => (
            <tr key={r.id} id={`request-${r.id}`} className={highlightId === r.id ? 'bg-soft outline outline-2 -outline-offset-2 outline-fg' : ''}>
              {showEmployee && <td className={`${TD} font-medium text-fg`}>{r.employee_name}</td>}
              {showManager && <td className={`${TD} text-muted`}>{r.line_manager_name || '—'}</td>}
              <td className={TD}>{leaveLabel(r)}</td>
              <td className={`${TD} whitespace-nowrap`}>{formatRange(r.start_date, r.end_date)}</td>
              <td className={TD}>{r.total_days}</td>
              <td className={`${TD} max-w-[14rem] truncate text-muted`} title={r.reason}>{r.reason || '—'}</td>
              <td className={TD}>
                <StatusBadge status={r.status} />
                {r.decided_by_name && ['Approved', 'Rejected'].includes(r.status) && (
                  <div className="mt-1 text-[0.8125rem] text-muted" title={r.decision_note || undefined}>by {r.decided_by_name}</div>
                )}
              </td>
              {actions && <td className="whitespace-nowrap py-3 text-right align-top">{actions(r)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Balance tiles for one person: label on top, serif figure, muted supporting text.
export function BalanceCards({ balances }) {
  if (!balances) return <Spinner />;
  if (!balances.length) return <EmptyState>No leave entitlements set up yet. Contact HR.</EmptyState>;
  return (
    <div className="grid grid-cols-1 gap-px border border-line bg-line sm:grid-cols-2">
      {balances.map((b) => {
        const total = b.unlimited ? 0 : Math.max(b.entitlement + b.adjustment, 0);
        const pct = (n) => (total > 0 ? `${Math.min((n / total) * 100, 100)}%` : '0%');
        return (
          <div key={b.leave_type} className="bg-surface p-[var(--tile-pad)]">
            <div className="eyebrow">{b.leave_type}</div>
            {b.unlimited ? (
              <div className="figure mt-3 text-fg">Unlimited</div>
            ) : (
              <div className="mt-3 flex items-baseline gap-2">
                <span className="figure text-fg">{b.available}</span>
                <span className="text-[0.9375rem] text-muted">of {total} left</span>
              </div>
            )}
            {!b.unlimited && (
              <div className="mt-4 flex h-1 overflow-hidden bg-alt" aria-hidden="true">
                <div className="bg-fg" style={{ width: pct(b.used) }} />
                <div className="bg-line-strong" style={{ width: pct(b.pending) }} />
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-x-4 text-[0.9375rem] tabular-nums text-muted">
              <span>{b.used} used</span>
              <span>{b.pending} pending</span>
              {b.adjustment !== 0 && <span>{b.adjustment > 0 ? '+' : ''}{b.adjustment} adjusted</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// People × leave types grid (team / all staff).
export function BalanceMatrix({ people, types }) {
  if (!people || !types) return <Spinner />;
  if (!people.length) return <EmptyState>No one to show.</EmptyState>;
  return (
    <div className="relative -mx-[var(--tile-pad)] overflow-x-auto px-[var(--tile-pad)]">
      <table className="w-full min-w-[720px] border-collapse text-left">
        <thead>
          <tr className="border-b">
            <th className={TH}>Employee</th>
            {types.map((t) => <th key={t.name} className={TH}>{t.name.replace(' Leave', '')}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y">
          {people.map((p) => (
            <tr key={p.user_id}>
              <td className={TD}>
                <div className="font-medium text-fg">{p.name}</div>
                <div className="text-[0.8125rem] text-muted">{p.location}</div>
              </td>
              {types.map((t) => {
                const b = p.balances.find((x) => x.leave_type === t.name);
                if (!b) return <td key={t.name} className={`${TD} text-muted`}>N/A</td>;
                return (
                  <td key={t.name} className={TD} title={b.unlimited ? `${b.used} used, ${b.pending} pending` : `Entitlement ${b.entitlement}, adjusted ${b.adjustment}, used ${b.used}, pending ${b.pending}`}>
                    {b.unlimited ? (
                      <span className="text-muted">∞ <span className="text-[0.8125rem]">({b.used} used)</span></span>
                    ) : (
                      <span className={b.available <= 0 ? 'font-semibold text-danger' : 'text-fg'}>
                        {b.available}<span className="text-[0.8125rem] text-muted"> / {b.entitlement + b.adjustment}</span>
                      </span>
                    )}
                    {b.pending > 0 && <div className="text-[0.8125rem] text-muted">{b.pending} pending</div>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PasswordFields({ onSubmit, busy, requireCurrent = true, submitLabel = 'Update password' }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  return (
    <form
      className="space-y-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (next !== confirm) return setError('New passwords do not match.');
        setError('');
        const ok = await onSubmit({ current_password: current, new_password: next });
        if (ok) { setCurrent(''); setNext(''); setConfirm(''); }
      }}
    >
      {error && <Notice notice={{ type: 'error', message: error }} />}
      {requireCurrent && (
        <div>
          <label className="label" htmlFor="pw-current">Current password</label>
          <input id="pw-current" type="password" className="input" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
        </div>
      )}
      <div>
        <label className="label" htmlFor="pw-new">New password</label>
        <input id="pw-new" type="password" className="input" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={10} required />
        <p className="mt-1.5 text-[0.8125rem] text-muted">At least 10 characters.</p>
      </div>
      <div>
        <label className="label" htmlFor="pw-confirm">Confirm new password</label>
        <input id="pw-confirm" type="password" className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" aria-invalid={Boolean(error) || undefined} required />
      </div>
      <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
    </form>
  );
}

// Re-run `load` every `ms` while the tab is visible ("live" views).
export function usePolling(load, ms) {
  useEffect(() => {
    const tick = () => document.visibilityState === 'visible' && load();
    const t = setInterval(tick, ms);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, [load, ms]);
}
