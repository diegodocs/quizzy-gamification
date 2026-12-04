import { EmailClient } from '@azure/communication-email';
import { DefaultAzureCredential } from '@azure/identity';
import type { Config } from './config.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/** Logs emails to the console and keeps them in memory (local dev & tests). */
export class ConsoleMailer implements Mailer {
  outbox: Mail[] = [];
  constructor(private quiet = false) {}
  async send(mail: Mail) {
    this.outbox.push(mail);
    if (!this.quiet) console.log(`\n📧 [dev mail] to=${mail.to} subject="${mail.subject}"\n${mail.text}\n`);
  }
}

export class AcsMailer implements Mailer {
  private client: EmailClient;
  constructor(
    cfg: { endpoint?: string | null; connectionString?: string | null },
    private sender: string,
  ) {
    this.client = cfg.connectionString
      ? new EmailClient(cfg.connectionString)
      : new EmailClient(cfg.endpoint!, new DefaultAzureCredential());
  }
  async send(mail: Mail) {
    const poller = await this.client.beginSend({
      senderAddress: this.sender,
      recipients: { to: [{ address: mail.to }] },
      content: { subject: mail.subject, plainText: mail.text, html: mail.html },
    });
    await poller.pollUntilDone();
  }
}

export function createMailer(config: Config): Mailer {
  if (config.acsConnectionString || config.acsEndpoint) {
    return new AcsMailer({ endpoint: config.acsEndpoint, connectionString: config.acsConnectionString }, config.emailSender);
  }
  return new ConsoleMailer();
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function actionEmail(opts: { to: string; subject: string; intro: string; button: string; url: string }): Mail {
  return {
    to: opts.to,
    subject: opts.subject,
    text: `${opts.intro}\n\n${opts.button}: ${opts.url}\n\nIf you didn't request this, you can ignore this email.`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto">
<h2>🎉 Quizzy</h2><p>${esc(opts.intro)}</p>
<p><a href="${esc(opts.url)}" style="background:#7c3aed;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${esc(opts.button)}</a></p>
<p style="color:#666;font-size:13px">If you didn't request this, you can ignore this email.</p></div>`,
  };
}
