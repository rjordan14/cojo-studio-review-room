import "server-only";
import nodemailer from "nodemailer";

// Programmatic email delivery. No AI is involved in sending.
//
// Primary: Gmail SMTP, signed in as GMAIL_USER with a Google app password
// (GMAIL_APP_PASSWORD). The email comes from Ryan's own Gmail account, as the
// briefing always has, and appears in his Sent folder.
// Backup (optional): Resend's HTTP API (RESEND_API_KEY + EMAIL_FROM). Used
// only if Gmail is not configured or Gmail refuses the message.

export const DEFAULT_RECIPIENTS = "rjordan14@gmail.com";

export function recipients(): string[] {
  return (process.env.EMAIL_TO || DEFAULT_RECIPIENTS)
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
}

export function emailConfig() {
  const gmail = !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
  const resend = !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
  return { gmail, resend, configured: gmail || resend, recipients: recipients().length };
}

export type Message = { to: string[]; subject: string; html: string; text: string };
export type SendResult = { provider: string; messageId: string };

async function viaGmail(m: Message): Promise<SendResult> {
  const user = process.env.GMAIL_USER as string;
  const transport = nodemailer.createTransport({
    // SMTP_HOST/SMTP_PORT exist only so tests can point at a local server.
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port: Number(process.env.SMTP_PORT || 465),
    secure: (process.env.SMTP_PORT || "465") === "465",
    auth: { user, pass: (process.env.GMAIL_APP_PASSWORD as string).replace(/\s+/g, "") },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  const info = await transport.sendMail({
    from: { name: process.env.EMAIL_FROM_NAME || "CoJo Studio Review Room", address: user },
    to: m.to,
    subject: m.subject,
    text: m.text,
    html: m.html,
    headers: { "X-CoJo-Review-Room": "daily-email" },
  });
  if (!info.accepted?.length) throw new Error(`Gmail accepted no recipients (rejected: ${info.rejected?.join(", ") || "unknown"})`);
  return { provider: "gmail", messageId: info.messageId };
}

async function viaResend(m: Message): Promise<SendResult> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM,
      to: m.to,
      subject: m.subject,
      html: m.html,
      text: m.text,
      headers: { "X-CoJo-Review-Room": "daily-email" },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!res.ok || !body.id) throw new Error(`Resend HTTP ${res.status}: ${body.message || "no id returned"}`);
  return { provider: "resend", messageId: body.id };
}

// Tries Gmail, then Resend. Each provider gets one retry after a short pause,
// since most SMTP failures (timeouts, 421 "try again later") are transient.
export async function sendEmail(m: Message): Promise<SendResult> {
  const cfg = emailConfig();
  const providers: [string, (m: Message) => Promise<SendResult>][] = [];
  if (cfg.gmail) providers.push(["gmail", viaGmail]);
  if (cfg.resend) providers.push(["resend", viaResend]);
  if (!providers.length) throw new Error("Email is not configured: set GMAIL_USER and GMAIL_APP_PASSWORD (or RESEND_API_KEY and EMAIL_FROM)");
  if (!m.to.length) throw new Error("No valid recipients in EMAIL_TO");
  const errors: string[] = [];
  for (const [name, fn] of providers) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        return await fn(m);
      } catch (e) {
        errors.push(`${name} attempt ${attempt}: ${(e as Error).message}`.slice(0, 400));
        // Bad credentials won't fix themselves; skip the retry.
        if (/535|auth|credential|invalid login|401|403/i.test((e as Error).message)) break;
        if (attempt === 1) await new Promise((r) => setTimeout(r, 2_000));
      }
    }
  }
  throw new Error(errors.join(" | "));
}
