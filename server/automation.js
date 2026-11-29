// Scheduled automation, run once per working day by Vercel Cron (GET /api/cron/daily)
// or on demand by an Administrator (Staff → Automation → Run now).
//
//   1. Approver reminders  — pending requests older than AUTOMATION_REMINDER_DAYS working days;
//                            repeated every AUTOMATION_REMINDER_DAYS working days while still pending.
//   2. Escalation          — pending requests older than AUTOMATION_ESCALATE_DAYS working days, or
//                            starting within AUTOMATION_START_SOON_DAYS days: one email to all
//                            Administrators, once per request.
//   3. Set-up reminders    — staff whose set-up link expired unused get one fresh link (once).
//   4. Weekly digest       — Mondays: "who's out this week" to Administrators (everyone) and
//                            Approvers (their direct reports). Skipped when nobody is out.
//
// Every email is recorded in email_log, so running twice on the same day never double-sends.

const mailer = require('./mailer');
const auth = require('./auth');
const { audit } = require('./audit');
const { todayIso, parseISODate, toISODate, countBusinessDays, DAY_MS } = require('./dates');
const { formatRange } = require('./format');

const EMAIL_LOG_SQL = `
CREATE TABLE IF NOT EXISTS email_log (
  id         SERIAL PRIMARY KEY,
  kind       TEXT NOT NULL,          -- reminder | escalation | setup_reminder | weekly_digest
  ref        TEXT NOT NULL,          -- request id, user id or week start
  recipient  TEXT NOT NULL,
  sent_on    DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (kind, ref, recipient, sent_on)
)`;

const posInt = (v, d) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : d;
};
const flag = (v) => v !== 'false' && v !== '0';

function config() {
  return {
    enabled: flag(process.env.AUTOMATION_ENABLED),
    reminder_days: posInt(process.env.AUTOMATION_REMINDER_DAYS, 2),
    escalate_days: posInt(process.env.AUTOMATION_ESCALATE_DAYS, 5),
    start_soon_days: posInt(process.env.AUTOMATION_START_SOON_DAYS, 2),
    setup_reminders: flag(process.env.AUTOMATION_SETUP_REMINDERS),
    weekly_digest: flag(process.env.AUTOMATION_WEEKLY_DIGEST),
    cron_secret_set: Boolean(process.env.CRON_SECRET),
    email: mailer.emailConfigured(),
  };
}

let tableReady;
function ensureTable(db) {
  if (!tableReady) tableReady = db.query(EMAIL_LOG_SQL).catch((err) => { tableReady = undefined; throw err; });
  return tableReady;
}

const TZ = () => process.env.COMPANY_TIMEZONE || 'Asia/Singapore';
const dateInTz = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
const addDays = (iso, n) => toISODate(new Date(parseISODate(iso).getTime() + n * DAY_MS));

// Working days elapsed after `fromIso` up to and including `toIso` (0 if same day or earlier).
function workingDaysBetween(fromIso, toIso) {
  if (toIso <= fromIso) return 0;
  return countBusinessDays(parseISODate(addDays(fromIso, 1)), parseISODate(toIso));
}

async function pendingRequests(db, today) {
  const { rows } = await db.query(`
    SELECT r.id, r.user_id, u.name AS employee_name, u.manager_id,
           m.name AS line_manager_name, m.email AS manager_email,
           (m.id IS NOT NULL AND m.active AND m.role IN ('approver', 'admin')) AS manager_can_approve,
           r.leave_type, to_char(r.start_date, 'YYYY-MM-DD') AS start_date, to_char(r.end_date, 'YYYY-MM-DD') AS end_date,
           r.total_days, r.created_at
    FROM leave_requests r
    JOIN users u ON u.id = r.user_id
    LEFT JOIN users m ON m.id = u.manager_id
    WHERE r.status = 'Pending' AND u.active
    ORDER BY r.start_date, r.id`);
  return rows.map((r) => ({ ...r, age_days: workingDaysBetween(dateInTz(r.created_at), today) }));
}

const activeAdmins = async (db) => (await db.query("SELECT id, name, email FROM users WHERE role = 'admin' AND active ORDER BY name")).rows;

async function lastSent(db, kind, ref) {
  const row = (await db.query("SELECT to_char(MAX(sent_on), 'YYYY-MM-DD') AS d FROM email_log WHERE kind = $1 AND ref = $2", [kind, ref])).rows[0];
  return row?.d || null;
}

// Claims a log row before sending; returns false if it was already sent today.
async function claim(db, kind, ref, recipient, today) {
  const { rows } = await db.query(
    'INSERT INTO email_log (kind, ref, recipient, sent_on) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING id',
    [kind, ref, recipient, today]);
  return rows.length > 0;
}
const release = (db, kind, ref, recipient, today) =>
  db.query('DELETE FROM email_log WHERE kind = $1 AND ref = $2 AND recipient = $3 AND sent_on = $4', [kind, ref, recipient, today]);

// Sends one email covering several refs; claims each ref per recipient so re-runs skip it.
async function deliver(db, ctx, { kind, refs, recipients, sendFn, describe }) {
  if (ctx.dryRun) {
    ctx.planned.push({ kind, to: recipients.map((r) => r.email), summary: describe });
    return;
  }
  const claimed = [];
  for (const rec of recipients) {
    for (const ref of refs) {
      if (await claim(db, kind, ref, rec.email, ctx.today)) claimed.push([ref, rec.email]);
    }
  }
  if (!claimed.length) return; // already sent today
  const ok = await sendFn();
  if (ok) {
    ctx.counts[kind] = (ctx.counts[kind] || 0) + 1;
    ctx.sent.push({ kind, to: recipients.map((r) => r.email), summary: describe });
  } else {
    for (const [ref, email] of claimed) await release(db, kind, ref, email, ctx.today);
    ctx.failed.push({ kind, to: recipients.map((r) => r.email), error: mailer.lastEmailError() || 'email not configured' });
  }
}

async function runReminders(db, ctx, pending, admins) {
  const due = [];
  for (const r of pending) {
    if (r.age_days < ctx.cfg.reminder_days) continue;
    const last = await lastSent(db, 'reminder', String(r.id));
    if (last && workingDaysBetween(last, ctx.today) < ctx.cfg.reminder_days) continue; // includes "sent today"
    due.push(r);
  }
  // Group by approver: the line manager, or every Administrator (except the employee) if there is none.
  const byApprover = new Map();
  for (const r of due) {
    const approvers = r.manager_can_approve
      ? [{ name: r.line_manager_name, email: r.manager_email }]
      : admins.filter((a) => a.id !== r.user_id);
    for (const a of approvers) {
      if (!byApprover.has(a.email)) byApprover.set(a.email, { approver: a, requests: [] });
      byApprover.get(a.email).requests.push(r);
    }
  }
  for (const { approver, requests } of byApprover.values()) {
    await deliver(db, ctx, {
      kind: 'reminder',
      refs: requests.map((r) => String(r.id)),
      recipients: [approver],
      sendFn: () => mailer.sendPendingReminder(approver, requests),
      describe: `${requests.length} pending request(s) to ${approver.name}`,
    });
  }
}

async function runEscalations(db, ctx, pending, admins) {
  const soon = addDays(ctx.today, ctx.cfg.start_soon_days);
  const due = [];
  for (const r of pending) {
    if (!r.manager_can_approve) continue; // already with the Administrators
    const old = r.age_days >= ctx.cfg.escalate_days;
    const startsSoon = r.start_date <= soon;
    if (!old && !startsSoon) continue;
    if (await lastSent(db, 'escalation', String(r.id))) continue; // once per request
    due.push({ ...r, why: old ? `Pending ${r.age_days} working days` : `Starts ${formatRange(r.start_date, r.start_date)}` });
  }
  // One email per set of Administrators (the employee never receives their own escalation).
  const groups = new Map();
  for (const r of due) {
    const recipients = admins.filter((a) => a.id !== r.user_id);
    if (!recipients.length) continue;
    const key = recipients.map((a) => a.email).join(',');
    if (!groups.has(key)) groups.set(key, { recipients, requests: [] });
    groups.get(key).requests.push(r);
  }
  for (const { recipients, requests } of groups.values()) {
    await deliver(db, ctx, {
      kind: 'escalation',
      refs: requests.map((r) => String(r.id)),
      recipients,
      sendFn: () => mailer.sendEscalation(recipients, requests),
      describe: `${requests.length} request(s) escalated to Administrators`,
    });
  }
}

async function runSetupReminders(db, ctx) {
  const { rows } = await db.query(`
    SELECT u.id, u.name, u.email FROM users u
    WHERE u.active AND u.password_hash IS NULL
      AND EXISTS (SELECT 1 FROM password_tokens t WHERE t.user_id = u.id)
      AND NOT EXISTS (SELECT 1 FROM password_tokens t WHERE t.user_id = u.id AND t.expires_at > now())
      AND NOT EXISTS (SELECT 1 FROM email_log l WHERE l.kind = 'setup_reminder' AND l.ref = u.id::text)
    ORDER BY u.name`);
  for (const user of rows) {
    await deliver(db, ctx, {
      kind: 'setup_reminder',
      refs: [String(user.id)],
      recipients: [user],
      sendFn: async () => {
        const token = await auth.createPasswordToken(db.query, user.id, auth.SETUP_HOURS);
        return mailer.sendPasswordLink(user, token, 'setup-reminder');
      },
      describe: `fresh set-up link to ${user.name}`,
    });
  }
}

async function runWeeklyDigest(db, ctx) {
  const weekday = parseISODate(ctx.today).getUTCDay();
  if (weekday !== 1 && !ctx.forceDigest) return;
  const monday = addDays(ctx.today, -((weekday + 6) % 7));
  const friday = addDays(monday, 4);
  const weekLabel = formatRange(monday, friday);
  const { rows: out } = await db.query(`
    SELECT r.id, u.name AS employee_name, u.manager_id, r.user_id, r.leave_type,
           to_char(r.start_date, 'YYYY-MM-DD') AS start_date, to_char(r.end_date, 'YYYY-MM-DD') AS end_date
    FROM leave_requests r JOIN users u ON u.id = r.user_id
    WHERE r.status = 'Approved' AND u.active AND r.start_date <= $2::date AND r.end_date >= $1::date
    ORDER BY r.start_date, u.name`, [monday, friday]);
  if (!out.length) return;

  const { rows: people } = await db.query("SELECT id, name, email, role FROM users WHERE active AND role IN ('admin', 'approver') ORDER BY name");
  for (const p of people) {
    const rows = p.role === 'admin' ? out : out.filter((r) => r.manager_id === p.id);
    if (!rows.length) continue;
    const scope = p.role === 'admin' ? 'the whole company' : 'your direct reports';
    await deliver(db, ctx, {
      kind: 'weekly_digest',
      refs: [monday],
      recipients: [p],
      sendFn: () => mailer.sendWeeklyDigest(p, weekLabel, rows, scope),
      describe: `who's-out digest (${rows.length} absence(s)) to ${p.name}`,
    });
  }
}

// actor: null for cron (logged as "System"). Returns a summary of what was (or would be) sent.
async function runDaily(db, { actor = null, dryRun = false, forceDigest = false, today = todayIso() } = {}) {
  const cfg = config();
  const ctx = { cfg, today, dryRun, forceDigest, planned: [], sent: [], failed: [], counts: {} };
  if (!cfg.enabled && !actor) return { ...summary(ctx), skipped: 'Automation is turned off (AUTOMATION_ENABLED=false).' };
  if (!cfg.email && !dryRun) return { ...summary(ctx), skipped: 'Email is not configured, so no reminders were sent.' };

  await ensureTable(db);
  const [pending, admins] = await Promise.all([pendingRequests(db, today), activeAdmins(db)]);
  await runReminders(db, ctx, pending, admins);
  await runEscalations(db, ctx, pending, admins);
  if (cfg.setup_reminders) await runSetupReminders(db, ctx);
  if (cfg.weekly_digest) await runWeeklyDigest(db, ctx);

  const result = summary(ctx);
  if (!dryRun) {
    await audit(db.query, actor, 'automation.run', `${actor ? `${actor.name} ran` : 'Scheduled'} automation: ${result.message}`);
  }
  return result;
}

function summary(ctx) {
  const c = ctx.counts;
  const parts = [
    `${c.reminder || 0} reminder${c.reminder === 1 ? '' : 's'}`,
    `${c.escalation || 0} escalation${c.escalation === 1 ? '' : 's'}`,
    `${c.setup_reminder || 0} set-up reminder${c.setup_reminder === 1 ? '' : 's'}`,
    `${c.weekly_digest || 0} weekly digest${c.weekly_digest === 1 ? '' : 's'}`,
  ];
  const message = ctx.dryRun
    ? (ctx.planned.length ? `${ctx.planned.length} email(s) would be sent.` : 'Nothing is due right now.')
    : `${parts.join(', ')} sent${ctx.failed.length ? `; ${ctx.failed.length} failed` : ''}.`;
  return { date: ctx.today, dry_run: ctx.dryRun, message, planned: ctx.planned, sent: ctx.sent, failed: ctx.failed };
}

async function recentRuns(db, limit = 10) {
  const { rows } = await db.query(
    "SELECT id, actor_name, summary, created_at FROM audit_log WHERE action = 'automation.run' ORDER BY created_at DESC LIMIT $1", [limit]);
  return rows;
}

module.exports = { config, runDaily, recentRuns, workingDaysBetween, EMAIL_LOG_SQL };
