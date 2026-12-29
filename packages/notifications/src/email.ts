import { randomUUID } from "node:crypto";
import net from "node:net";
import tls from "node:tls";

export type SmtpConfig = {
  host: string;
  port: number;
  secure: "tls" | "starttls" | "none";
  username: string | null;
  password: string | null;
  tlsVerify: boolean;
};

export type ResendConfig = {
  apiKey: string;
};

export type EmailDeliveryConfig =
  | {
      provider: "smtp";
      fromAddress: string;
      fromName: string | null;
      recipients: string[];
      smtp: SmtpConfig;
    }
  | {
      provider: "resend";
      fromAddress: string;
      fromName: string | null;
      recipients: string[];
      resendApiKey: string;
    };

export type EmailMessage = {
  subject: string;
  text: string;
  html: string;
  idempotencyKey: string;
};

export type EmailSendResult = {
  provider: "smtp" | "resend";
  messageId: string | null;
};

const emailPattern =
  /^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[^\s@<>()",;:\\[\]]+$/;

export function validateEmailAddress(value: string): boolean {
  return (
    value.length <= 254 &&
    !/[\r\n]/.test(value) &&
    emailPattern.test(value.trim())
  );
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function encodeHeaderWord(value: string): string {
  const clean = value.replace(/[\r\n]+/g, " ").trim();
  if (/^[\x20-\x7E]*$/.test(clean) && clean.length <= 78) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

function headerAddress(name: string | null, address: string) {
  const cleanAddress = address.trim();
  if (!validateEmailAddress(cleanAddress))
    throw new Error("Invalid email address.");
  const cleanName = name?.replace(/[\r\n]+/g, " ").trim();
  return cleanName
    ? `${encodeHeaderWord(cleanName)} <${cleanAddress}>`
    : cleanAddress;
}

function base64Lines(value: string) {
  const encoded = Buffer.from(value, "utf8").toString("base64");
  return encoded.replace(/.{1,76}/g, "$&\r\n");
}

export function buildEmailMime(
  config: Pick<EmailDeliveryConfig, "fromAddress" | "fromName">,
  recipients: string[],
  message: Pick<EmailMessage, "subject" | "text" | "html">,
) {
  for (const recipient of recipients)
    if (!validateEmailAddress(recipient))
      throw new Error("Invalid recipient email address.");
  const boundary = `pontria-${randomUUID()}`;
  const domain = config.fromAddress.split("@")[1] ?? "pontria.local";
  const headers = [
    `From: ${headerAddress(config.fromName, config.fromAddress)}`,
    `To: ${recipients.map((recipient) => recipient.trim()).join(", ")}`,
    `Subject: ${encodeHeaderWord(message.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${randomUUID()}@${domain}>`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  const body = [
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    base64Lines(message.text),
    `--${boundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    base64Lines(message.html),
    `--${boundary}--`,
    "",
  ];
  return `${headers.join("\r\n")}\r\n\r\n${body.join("\r\n")}`;
}

class SmtpReader {
  private buffer = "";
  private lines: string[] = [];
  private waiters: Array<{
    resolve: (value: { code: number; lines: string[] }) => void;
    reject: (error: Error) => void;
  }> = [];
  private failure: Error | null = null;

  constructor(private socket: net.Socket | tls.TLSSocket) {
    this.bind(socket);
  }

  bind(socket: net.Socket | tls.TLSSocket) {
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      this.buffer += chunk;
      this.drain();
    });
    socket.on("error", (error) => this.fail(error));
    socket.on("close", () => {
      if (this.failure === null && this.waiters.length > 0)
        this.fail(new Error("SMTP connection closed by the server."));
    });
  }

  fail(error: Error) {
    this.failure = error;
    for (const waiter of this.waiters.splice(0)) waiter.reject(error);
  }

  private drain() {
    while (true) {
      const index = this.buffer.indexOf("\n");
      if (index < 0) return;
      this.lines.push(this.buffer.slice(0, index).replace(/\r$/, ""));
      this.buffer = this.buffer.slice(index + 1);
      if (this.lines.length === 0) continue;
      const last = this.lines[this.lines.length - 1] ?? "";
      if (/^\d{3}[ ]/.test(last) || /^\d{3}$/.test(last)) {
        const response = this.takeResponse();
        this.waiters.shift()?.resolve(response);
      }
    }
  }

  private takeResponse() {
    const lines = this.lines;
    this.lines = [];
    const code = Number.parseInt(lines[0]?.slice(0, 3) ?? "0", 10);
    if (!Number.isInteger(code) || code < 100)
      throw new Error("Unreadable SMTP response.");
    return { code, lines };
  }

  response() {
    if (this.failure) return Promise.reject(this.failure);
    if (this.lines.length > 0) {
      const last = this.lines[this.lines.length - 1] ?? "";
      if (/^\d{3}[ ]/.test(last) || /^\d{3}$/.test(last)) {
        try {
          return Promise.resolve(this.takeResponse());
        } catch (error) {
          return Promise.reject(error);
        }
      }
    }
    return new Promise<{ code: number; lines: string[] }>((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
  }

  detach() {
    this.socket.removeAllListeners("data");
    this.socket.removeAllListeners("error");
    this.socket.removeAllListeners("close");
  }
}

function connectSocket(
  host: string,
  port: number,
  implicitTls: boolean,
  tlsVerify: boolean,
  existing?: net.Socket,
) {
  return new Promise<net.Socket | tls.TLSSocket>((resolve, reject) => {
    const options = {
      host,
      port,
      servername: net.isIP(host) ? undefined : host,
      rejectUnauthorized: tlsVerify,
      ...(existing ? { socket: existing } : {}),
    };
    const socket = implicitTls
      ? tls.connect(options)
      : net.connect({ host, port });
    const readyEvent = implicitTls || existing ? "secureConnect" : "connect";
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error("SMTP connection timeout exceeded."));
    }, 15_000);
    socket.once(readyEvent, () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    socket.setTimeout(15_000, () => {
      socket.destroy(new Error("SMTP timeout exceeded."));
    });
  });
}

async function sendSmtp(
  config: Extract<EmailDeliveryConfig, { provider: "smtp" }>,
  message: EmailMessage,
): Promise<EmailSendResult> {
  const { smtp } = config;
  if (!config.recipients.length) throw new Error("No recipient configured.");
  const mime = buildEmailMime(config, config.recipients, message);
  let socket = await connectSocket(
    smtp.host,
    smtp.port,
    smtp.secure === "tls",
    smtp.tlsVerify,
  );
  let reader = new SmtpReader(socket);
  const send = (line: string) => {
    socket.write(`${line}\r\n`);
  };
  const expect = async (code: number, context: string) => {
    const response = await reader.response();
    if (response.code !== code)
      throw new Error(
        `SMTP ${context} : ${response.lines.join(" ").slice(0, 200)}`,
      );
    return response;
  };
  try {
    await expect(220, "accueil");
    send("EHLO pontria.local");
    let ehlo = await expect(250, "EHLO");
    if (smtp.secure === "starttls") {
      send("STARTTLS");
      await expect(220, "STARTTLS");
      reader.detach();
      socket = await connectSocket(
        smtp.host,
        smtp.port,
        true,
        smtp.tlsVerify,
        socket,
      );
      reader = new SmtpReader(socket);
      send("EHLO pontria.local");
      ehlo = await expect(250, "EHLO TLS");
    }
    const capabilities = ehlo.lines.join("\n").toUpperCase();
    if (smtp.username && smtp.password) {
      const authLine =
        ehlo.lines.find((line) => line.toUpperCase().includes("AUTH")) ?? "";
      if (capabilities.includes("PLAIN") || !authLine.includes("LOGIN")) {
        send(
          `AUTH PLAIN ${Buffer.from(`\0${smtp.username}\0${smtp.password}`, "utf8").toString("base64")}`,
        );
        await expect(235, "authentication");
      } else {
        send("AUTH LOGIN");
        await expect(334, "AUTH LOGIN");
        send(Buffer.from(smtp.username, "utf8").toString("base64"));
        await expect(334, "SMTP username");
        send(Buffer.from(smtp.password, "utf8").toString("base64"));
        await expect(235, "SMTP password");
      }
    }
    send(`MAIL FROM:<${config.fromAddress.trim()}>`);
    await expect(250, "MAIL FROM");
    for (const recipient of config.recipients) {
      send(`RCPT TO:<${recipient.trim()}>`);
      const response = await reader.response();
      if (response.code !== 250 && response.code !== 251)
        throw new Error(
          `SMTP RCPT TO : ${response.lines.join(" ").slice(0, 200)}`,
        );
    }
    send("DATA");
    await expect(354, "DATA");
    const stuffed = mime.replace(/^\./gm, "..");
    socket.write(`${stuffed}\r\n.\r\n`);
    await expect(250, "message sending");
    send("QUIT");
    return { provider: "smtp", messageId: null };
  } finally {
    reader.detach();
    socket.end();
    socket.destroy();
  }
}

async function sendResend(
  config: Extract<EmailDeliveryConfig, { provider: "resend" }>,
  message: EmailMessage,
  fetchImpl: typeof fetch,
): Promise<EmailSendResult> {
  if (!config.recipients.length) throw new Error("No recipient configured.");
  const from = config.fromName?.trim()
    ? `${config.fromName.trim()} <${config.fromAddress.trim()}>`
    : config.fromAddress.trim();
  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.resendApiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": message.idempotencyKey.slice(0, 256),
    },
    body: JSON.stringify({
      from,
      to: config.recipients,
      subject: message.subject,
      text: message.text,
      html: message.html,
    }),
  });
  const body = (await response.json().catch(() => null)) as {
    id?: unknown;
    message?: unknown;
  } | null;
  if (!response.ok) {
    const detail =
      typeof body?.message === "string"
        ? body.message
        : `HTTP status ${response.status}`;
    throw new Error(`Resend : ${detail}`);
  }
  return {
    provider: "resend",
    messageId: typeof body?.id === "string" ? body.id : null,
  };
}

export async function sendEmail(
  config: EmailDeliveryConfig,
  message: EmailMessage,
  options: { fetchImpl?: typeof fetch } = {},
): Promise<EmailSendResult> {
  if (!validateEmailAddress(config.fromAddress))
    throw new Error("Invalid sender address.");
  if (!config.recipients.length) throw new Error("No recipient configured.");
  if (config.provider === "smtp") return sendSmtp(config, message);
  return sendResend(config, message, options.fetchImpl ?? fetch);
}
