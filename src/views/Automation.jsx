import { useCallback, useEffect, useState } from 'react';
import { formatDateTime } from '../lib/dates';
import { EmptyState, Notice, Spinner } from '../components';

// Admin panel for the scheduled email automation (server/automation.js).
// Settings come from Vercel environment variables; this view shows them, the last runs,
// and lets an Administrator preview or run the job now.
export default function Automation({ api, emailEnabled }) {
  const [data, setData] = useState(null);
  const [notice, setNotice] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    api('/admin/automation').then(setData).catch((err) => err.status !== 401 && setNotice({ type: 'error', message: err.message }));
  }, [api]);
  useEffect(() => { load(); }, [load]);

  const run = async (body, key) => {
    setBusy(key);
    setNotice(null);
    try {
      const res = await api('/admin/automation/run', { method: 'POST', body });
      if (body.dry_run) setPreview(res);
      else {
        setPreview(null);
        setNotice({ type: res.failed?.length ? 'warning' : 'success', message: res.skipped || res.message });
        load();
      }
    } catch (err) {
      setNotice({ type: 'error', message: err.message });
    } finally {
      setBusy('');
    }
  };

  const c = data?.config;
  const rules = c ? [
    ['Approver reminder', `After ${c.reminder_days} working day${c.reminder_days === 1 ? '' : 's'} pending, then every ${c.reminder_days}`, true],
    ['Escalation to Administrators', `After ${c.escalate_days} working days, or when leave starts within ${c.start_soon_days} days`, true],
    ['Set-up link reminder', 'One fresh link when the first one expired unused', c.setup_reminders],
    ["Who's out this week", 'Mondays, to Administrators and Approvers', c.weekly_digest],
  ] : [];

  return (
    <section className="card">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="eyebrow mb-2">Automation</div>
          <h2 className="card-title">Reminders &amp; digests</h2>
          <p className="mt-1 max-w-reading text-[0.9375rem] text-muted">
            Runs every weekday at 09:00 Singapore time. Each email is sent once, even if the job runs twice.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => run({ dry_run: true }, 'preview')}>
            {busy === 'preview' ? 'Checking…' : 'Preview'}
          </button>
          <button type="button" className="btn-primary btn-sm" disabled={Boolean(busy) || !emailEnabled} onClick={() => run({}, 'run')}>
            {busy === 'run' ? 'Running…' : 'Run now'}
          </button>
        </div>
      </div>

      {notice && <div className="mb-6"><Notice notice={notice} onDismiss={() => setNotice(null)} /></div>}

      {!c ? <Spinner /> : (
        <>
          <div className="mb-6 flex flex-wrap gap-2">
            <span className={c.cron_secret_set && c.enabled ? 'chip chip-live' : 'chip chip-warning'}>
              {!c.cron_secret_set ? 'Schedule off: CRON_SECRET not set' : c.enabled ? 'Schedule on' : 'Schedule paused (AUTOMATION_ENABLED=false)'}
            </span>
            <span className={c.email ? 'chip chip-live' : 'chip chip-warning'}>{c.email ? 'Email connected' : 'Email not configured'}</span>
          </div>

          <div className="grid grid-cols-1 gap-px border border-line bg-line sm:grid-cols-2">
            {rules.map(([title, text, on]) => (
              <div key={title} className="bg-surface p-5">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-fg">{title}</h3>
                  <span className={on ? 'chip chip-live' : 'chip chip-muted'}>{on ? 'On' : 'Off'}</span>
                </div>
                <p className="mt-2 text-[0.9375rem] text-muted">{text}</p>
              </div>
            ))}
          </div>

          {preview && (
            <div className="mt-6 border border-line bg-alt p-5">
              <div className="eyebrow mb-3">Preview · {preview.date}</div>
              {preview.planned.length === 0 ? (
                <p className="text-[0.9375rem] text-fg">Nothing is due right now.</p>
              ) : (
                <ul className="space-y-1.5 text-[0.9375rem]">
                  {preview.planned.map((p, i) => (
                    <li key={i}><span className="font-medium">{p.summary}</span> <span className="text-muted">→ {p.to.join(', ')}</span></li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="mt-8">
            <div className="eyebrow mb-3">Recent runs</div>
            {data.runs.length === 0 ? <EmptyState>No runs yet.</EmptyState> : (
              <ul className="divide-y border-y text-[0.9375rem]">
                {data.runs.map((r) => (
                  <li key={r.id} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:gap-4">
                    <span className="w-36 shrink-0 tabular-nums text-muted">{formatDateTime(r.created_at)}</span>
                    <span>{r.summary}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className="mt-6 text-[0.9375rem] text-muted">
            Timings are set with <code>AUTOMATION_*</code> environment variables in Vercel. See the README.
          </p>
        </>
      )}
    </section>
  );
}
