// Email notifications over SMTP (Google Workspace, Resend, SendGrid, … all speak SMTP).
// If SMTP isn't configured, emails are skipped and the app keeps working.
// Templates follow the IXS brand sheet (paper palette, Newsreader + Inter, square
// panels, pill buttons, colour only for status).

const nodemailer = require('nodemailer');
const { formatRange } = require('./format');

let transport;
let testTransport;
let lastError = '';

const smtpConfigured = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
const emailConfigured = () => Boolean(testTransport) || smtpConfigured();

// Links in emails always use the configured URL, never the request's Host header
// (prevents password-reset link poisoning).
function appUrl() {
  const url = process.env.APP_URL
    || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '');
  return url.replace(/\/+$/, '');
}

function getTransport() {
  if (testTransport) return testTransport;
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 465);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 8000,
    });
  }
  return transport;
}

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// IXS paper palette, inlined (email clients ignore CSS variables and <style> blocks).
const C = {
  bg: '#f4f5f1', surface: '#ffffff', border: '#e3e5df', text: '#111318', muted: '#5a5f66', primary: '#111318', primaryFg: '#ffffff',
};
const SANS = "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Arial, sans-serif";
const SERIF = "Newsreader, 'Times New Roman', Times, Georgia, serif";
const LABEL = `font-family:${SANS};font-size:12px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:${C.muted}`;

// heading: serif title. lines: paragraphs ('' = spacer). facts: [[label, value]] shown as a key/value block.
// table: { columns: [..], rows: [[..]] } for digests. link/linkLabel: one primary pill button.
function layout({ heading, lines = [], facts = [], table, link, linkLabel }) {
  const text = [
    ...(heading ? [heading, ''] : []),
    ...lines,
    ...(facts.length ? ['', ...facts.map(([k, v]) => `${k}: ${v}`)] : []),
    ...(table ? ['', table.columns.join(' | '), ...table.rows.map((r) => r.join(' | '))] : []),
    ...(link ? ['', `${linkLabel}: ${link}`] : []),
    '', '— IXS Leave Portal (automated message)',
  ].join('\n');

  const p = (l) => (l ? `<p style="margin:0 0 12px;font-family:${SANS};font-size:16px;line-height:1.55;color:${C.text}">${escapeHtml(l)}</p>` : '');
  const factsHtml = facts.length ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:8px 0 4px;border-collapse:collapse">
${facts.map(([k, v]) => `<tr><td style="padding:10px 0;border-top:1px solid ${C.border};${LABEL};width:34%;vertical-align:top">${escapeHtml(k)}</td><td style="padding:10px 0;border-top:1px solid ${C.border};font-family:${SANS};font-size:15px;color:${C.text};vertical-align:top">${escapeHtml(v)}</td></tr>`).join('\n')}
</table>` : '';
  const tableHtml = table ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:8px 0 4px;border-collapse:collapse">
<tr>${table.columns.map((c) => `<th align="left" style="padding:8px 8px 8px 0;border-bottom:1px solid ${C.border};${LABEL}">${escapeHtml(c)}</th>`).join('')}</tr>
${table.rows.map((r) => `<tr>${r.map((v) => `<td style="padding:10px 8px 10px 0;border-bottom:1px solid ${C.border};font-family:${SANS};font-size:15px;color:${C.text};vertical-align:top">${escapeHtml(v)}</td>`).join('')}</tr>`).join('\n')}
</table>` : '';
  const button = link ? `<p style="margin:24px 0 4px"><a href="${escapeHtml(link)}" style="display:inline-block;background:${C.primary};color:${C.primaryFg};font-family:${SANS};font-size:15px;font-weight:600;line-height:1;padding:14px 22px;border-radius:999px;text-decoration:none">${escapeHtml(linkLabel)}</a></p>` : '';

  const html = `<!doctype html><html><body style="margin:0;padding:0;background:${C.bg}">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:${C.bg}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;background:${C.surface};border:1px solid ${C.border}">
<tr><td style="padding:24px 30px;border-bottom:1px solid ${C.border}"><span style="font-family:${SERIF};font-size:22px;font-weight:500;color:${C.text}">IXS</span><span style="${LABEL};padding-left:12px">Leave Portal</span></td></tr>
<tr><td style="padding:30px">
${heading ? `<h1 style="margin:0 0 16px;font-family:${SERIF};font-size:26px;line-height:1.15;font-weight:500;color:${C.text}">${escapeHtml(heading)}</h1>` : ''}
${lines.map(p).join('\n')}
${factsHtml}
${tableHtml}
${button}
</td></tr>
<tr><td style="padding:18px 30px;border-top:1px solid ${C.border};font-family:${SANS};font-size:13px;color:${C.muted}">Automated message from the IXS Leave Portal. Replies to this address are not monitored.</td></tr>
</table></td></tr></table></body></html>`;
  return { text, html };
}

// Returns true (sent), false (failed) or null (email not configured). Never throws.
async function send({ to, subject, ...content }) {
  if (!emailConfigured() || !to?.length) return null;
  try {
    await getTransport().sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER,
      to,
      subject,
      ...layout(content),
    });
    lastError = '';
    return true;
  } catch (err) {
    lastError = String(err.message || err).slice(0, 300);
    console.error('Email send failed:', lastError);
    return false;
  }
}

const daysLabel = (n) => `${n} working day${n === 1 ? '' : 's'}`;

function requestFacts(r) {
  return [
    ['Employee', r.employee_name],
    ['Leave type', `${r.leave_type}${r.details ? ` — ${r.details}` : ''}`],
    ['Dates', `${formatRange(r.start_date, r.end_date)} (${daysLabel(r.total_days)})`],
    ...(r.reason ? [['Reason', r.reason]] : []),
  ];
}

const reviewLink = (id) => (appUrl() ? `${appUrl()}/?view=approvals&request=${id}` : '');

function sendNewRequest(recipients, request) {
  return send({
    to: recipients.map((u) => u.email),
    subject: `Leave request to review: ${request.employee_name} — ${request.leave_type}`,
    heading: 'Leave request to review',
    lines: [`${request.employee_name} has requested leave and it is waiting for your approval.`],
    facts: requestFacts(request),
    link: reviewLink(request.id),
    linkLabel: 'Review request',
  });
}

function sendDecision(employee, request) {
  const base = appUrl();
  const verb = request.status === 'Approved' ? 'approved' : 'rejected';
  return send({
    to: [employee.email],
    subject: `Your leave request was ${verb}: ${request.leave_type}, ${formatRange(request.start_date, request.end_date)}`,
    heading: `Leave ${verb}`,
    lines: [`Hi ${employee.name}, your leave request has been ${verb} by ${request.decided_by_name}.`],
    facts: [...requestFacts(request), ...(request.decision_note ? [['Comment', request.decision_note]] : [])],
    link: base ? `${base}/?view=mine` : '',
    linkLabel: 'Open Leave Portal',
  });
}

// kind: 'setup' (72h) | 'reset' (1h) | 'setup-reminder' (72h, sent by automation when the first link expired unused)
function sendPasswordLink(user, token, kind) {
  const base = appUrl();
  const setup = kind !== 'reset';
  const reminder = kind === 'setup-reminder';
  return send({
    to: [user.email],
    subject: reminder ? 'Reminder: set up your IXS Leave Portal password'
      : setup ? 'Set up your IXS Leave Portal password' : 'Reset your IXS Leave Portal password',
    heading: setup ? 'Welcome to the IXS Leave Portal' : 'Reset your password',
    lines: setup
      ? [
        reminder
          ? `Hi ${user.name}, your earlier set-up link expired before it was used, so here is a fresh one.`
          : `Hi ${user.name}, an account has been created for you on the IXS Leave Portal. You'll use it to request leave and check your balances.`,
        'Use the button below to choose your password. The link expires in 72 hours.',
      ]
      : [`Hi ${user.name}, we received a request to reset your Leave Portal password.`, 'Use the button below within 1 hour. If you did not ask for this, ignore this email.'],
    facts: setup ? [['Sign-in email', user.email]] : [],
    link: `${base}/?reset=${encodeURIComponent(token)}`,
    linkLabel: setup ? 'Set my password' : 'Reset my password',
  });
}

// Automation: nudge the approver about requests still pending.
function sendPendingReminder(approver, requests) {
  const n = requests.length;
  return send({
    to: [approver.email],
    subject: `Reminder: ${n} leave request${n === 1 ? '' : 's'} waiting for your approval`,
    heading: 'Leave requests waiting for you',
    lines: [`Hi ${approver.name}, ${n === 1 ? 'this request is' : 'these requests are'} still pending. Please approve or reject so your team can plan.`],
    table: {
      columns: ['Employee', 'Leave', 'Dates', 'Waiting'],
      rows: requests.map((r) => [r.employee_name, r.leave_type, formatRange(r.start_date, r.end_date), `${r.age_days} day${r.age_days === 1 ? '' : 's'}`]),
    },
    link: n === 1 ? reviewLink(requests[0].id) : (appUrl() ? `${appUrl()}/?view=approvals` : ''),
    linkLabel: n === 1 ? 'Review request' : 'Open approvals',
  });
}

// Automation: tell Administrators about requests that have waited too long or start soon.
function sendEscalation(admins, requests) {
  const n = requests.length;
  return send({
    to: admins.map((a) => a.email),
    subject: `Escalation: ${n} leave request${n === 1 ? '' : 's'} still pending`,
    heading: 'Pending leave needs attention',
    lines: ['The line manager has not acted on the requests below. As an Administrator you can approve or reject them in the portal.'],
    table: {
      columns: ['Employee', 'Approver', 'Dates', 'Waiting', 'Why'],
      rows: requests.map((r) => [r.employee_name, r.line_manager_name || 'Administrators', formatRange(r.start_date, r.end_date), `${r.age_days}d`, r.why]),
    },
    link: appUrl() ? `${appUrl()}/?view=approvals` : '',
    linkLabel: 'Open approvals',
  });
}

// Automation: Monday "who's out this week" digest.
function sendWeeklyDigest(recipient, weekLabel, rows, scopeLabel) {
  return send({
    to: [recipient.email],
    subject: `Who's out this week (${weekLabel})`,
    heading: "Who's out this week",
    lines: [`Approved leave for ${scopeLabel}, ${weekLabel}.`],
    table: {
      columns: ['Employee', 'Leave', 'Dates'],
      rows: rows.map((r) => [r.employee_name, r.leave_type, formatRange(r.start_date, r.end_date)]),
    },
    link: appUrl(),
    linkLabel: 'Open Leave Portal',
  });
}

const setTestTransport = (t) => { testTransport = t; };
const lastEmailError = () => lastError;

module.exports = {
  emailConfigured, appUrl, sendNewRequest, sendDecision, sendPasswordLink,
  sendPendingReminder, sendEscalation, sendWeeklyDigest, setTestTransport, lastEmailError, layout,
};
