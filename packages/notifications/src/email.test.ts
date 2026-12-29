import { createServer } from "node:net";
import { describe, expect, it } from "vitest";
import { buildEmailMime, encodeHeaderWord, sendEmail } from "./email";

async function fakeSmtp() {
  const received: string[] = [];
  const commands: string[] = [];
  const server = createServer((socket) => {
    socket.on("error", () => undefined);
    socket.setEncoding("utf8");
    let buffer = "";
    let inData = false;
    let data = "";
    socket.write("220 fake.smtp ready\r\n");
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      while (true) {
        const index = buffer.indexOf("\r\n");
        if (index < 0) break;
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        if (inData) {
          if (line === ".") {
            inData = false;
            received.push(data);
            data = "";
            socket.write("250 queued\r\n");
          } else {
            data += `${line}\r\n`;
          }
          continue;
        }
        commands.push(line);
        const upper = line.toUpperCase();
        if (upper.startsWith("EHLO")) {
          socket.write("250-fake.smtp\r\n250 AUTH PLAIN LOGIN\r\n");
        } else if (upper.startsWith("AUTH PLAIN")) {
          socket.write("235 authenticated\r\n");
        } else if (upper.startsWith("MAIL FROM")) {
          socket.write("250 ok\r\n");
        } else if (upper.startsWith("RCPT TO")) {
          socket.write("250 ok\r\n");
        } else if (upper === "DATA") {
          inData = true;
          socket.write("354 go ahead\r\n");
        } else if (upper === "QUIT") {
          socket.write("221 bye\r\n");
          socket.end();
        } else {
          socket.write("250 ok\r\n");
        }
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Fake SMTP did not bind.");
  return {
    port: address.port,
    commands,
    received,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}

describe("email notifications", () => {
  it("builds a MIME message with encoded headers and multipart content", () => {
    const mime = buildEmailMime(
      { fromAddress: "pontria@example.com", fromName: "Pontria" },
      ["ops@example.com"],
      {
        subject: "Critical alert — backup",
        text: "Plain text",
        html: "<p>HTML text</p>",
      },
    );
    expect(mime).toContain("From: Pontria <pontria@example.com>");
    expect(mime).toContain("To: ops@example.com");
    expect(mime).toContain("multipart/alternative");
    expect(mime).toContain(Buffer.from("Plain text").toString("base64"));
    expect(encodeHeaderWord("Critical alert — backup")).toMatch(
      /^=\?UTF-8\?B\?/,
    );
  });

  it("sends through a plain SMTP server with AUTH PLAIN", async () => {
    const server = await fakeSmtp();
    try {
      const result = await sendEmail(
        {
          provider: "smtp",
          fromAddress: "pontria@example.com",
          fromName: "Pontria",
          recipients: ["ops@example.com", "on-call@example.com"],
          smtp: {
            host: "127.0.0.1",
            port: server.port,
            secure: "none",
            username: "mailer",
            password: "secret-value",
            tlsVerify: true,
          },
        },
        {
          subject: "Alert",
          text: "Contenu",
          html: "<p>Contenu</p>",
          idempotencyKey: "alert/1",
        },
      );
      expect(result.provider).toBe("smtp");
      expect(
        server.commands.some((line) => line.startsWith("AUTH PLAIN")),
      ).toBe(true);
      expect(server.commands).toContain("MAIL FROM:<pontria@example.com>");
      expect(server.commands).toContain("RCPT TO:<ops@example.com>");
      expect(server.commands).toContain("RCPT TO:<on-call@example.com>");
      expect(server.received).toHaveLength(1);
      expect(server.received[0]).toContain("Subject:");
    } finally {
      await server.close();
    }
  });

  it("sends through the Resend API with an idempotency key", async () => {
    const requests: Array<{ url: string; init: RequestInit | undefined }> = [];
    const result = await sendEmail(
      {
        provider: "resend",
        fromAddress: "pontria@example.com",
        fromName: "Pontria",
        recipients: ["ops@example.com"],
        resendApiKey: "re_test_key",
      },
      {
        subject: "Alert",
        text: "Contenu",
        html: "<p>Contenu</p>",
        idempotencyKey: "pontria-alert/abc",
      },
      {
        fetchImpl: async (url, init) => {
          requests.push({ url: String(url), init });
          return Response.json({ id: "email_123" });
        },
      },
    );
    expect(result).toEqual({ provider: "resend", messageId: "email_123" });
    expect(requests[0]?.url).toBe("https://api.resend.com/emails");
    const headers = new Headers(requests[0]?.init?.headers);
    expect(headers.get("Authorization")).toBe("Bearer re_test_key");
    expect(headers.get("Idempotency-Key")).toBe("pontria-alert/abc");
    const body = JSON.parse(String(requests[0]?.init?.body)) as {
      from: string;
      to: string[];
      subject: string;
    };
    expect(body.from).toBe("Pontria <pontria@example.com>");
    expect(body.to).toEqual(["ops@example.com"]);
    expect(body.subject).toBe("Alert");
  });

  it("surfaces Resend API errors without leaking the API key", async () => {
    await expect(
      sendEmail(
        {
          provider: "resend",
          fromAddress: "pontria@example.com",
          fromName: null,
          recipients: ["ops@example.com"],
          resendApiKey: "re_secret_key",
        },
        {
          subject: "Alert",
          text: "Contenu",
          html: "<p>Contenu</p>",
          idempotencyKey: "pontria-alert/abc",
        },
        {
          fetchImpl: async () =>
            Response.json(
              { message: "The pontria.example domain is not verified." },
              { status: 403 },
            ),
        },
      ),
    ).rejects.toThrow("Resend : The pontria.example domain is not verified.");
  });
});
