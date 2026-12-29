import { createHash, createHmac } from "node:crypto";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";

export type S3StorageConfig = {
  endpoint: string;
  bucket: string;
  region: string;
  port: number;
  accessKey: string;
  secretKey: string;
  caCert: string;
};

export function encodeRfc3986(value: string) {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function artifactObjectKey(workspaceId: string, runId: string) {
  return `backups/${workspaceId}/${runId}.backup.json`;
}

export function s3StorageFingerprint(
  config: Pick<S3StorageConfig, "endpoint" | "port" | "bucket" | "region">,
) {
  return createHash("sha256")
    .update(
      `${config.endpoint.trim().toLowerCase()}:${config.port}|${config.bucket.trim()}|${config.region.trim()}`,
    )
    .digest("hex")
    .slice(0, 16);
}

function sha256Hex(value: Buffer | string) {
  return createHash("sha256").update(value).digest("hex");
}

function hmac(key: Buffer | string, value: string) {
  return createHmac("sha256", key).update(value).digest();
}

function s3Request(
  config: S3StorageConfig,
  method: "GET" | "PUT" | "DELETE",
  objectKey: string,
  body?: Buffer,
  contentType?: string,
): Promise<Buffer> {
  const canonicalUri = `/${encodeRfc3986(config.bucket.trim())}/${objectKey
    .split("/")
    .map(encodeRfc3986)
    .join("/")}`;
  const hostHeader =
    config.port === 443 ? config.endpoint : `${config.endpoint}:${config.port}`;
  const payloadHash = sha256Hex(body ?? Buffer.alloc(0));
  const now = new Date();
  const amzDate = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
  const dateStamp = amzDate.slice(0, 8);
  const region = config.region.trim() || "us-east-1";
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalHeaders = `host:${hostHeader}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const canonicalRequest = `${method}\n${canonicalUri}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${credentialScope}\n${sha256Hex(Buffer.from(canonicalRequest))}`;
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${config.secretKey}`, dateStamp), region), "s3"),
    "aws4_request",
  );
  const signature = hmac(signingKey, stringToSign).toString("hex");
  const headers: Record<string, string> = {
    Authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  if (body) headers["Content-Length"] = String(body.length);
  if (contentType) headers["Content-Type"] = contentType;
  const servername = isIP(config.endpoint) ? undefined : config.endpoint;
  return new Promise((resolve, reject) => {
    const request = httpsRequest(
      {
        hostname: config.endpoint,
        port: config.port,
        path: canonicalUri,
        method,
        headers,
        ...(config.caCert ? { ca: config.caCert } : {}),
        ...(servername ? { servername } : {}),
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          const status = response.statusCode ?? 0;
          const payload = Buffer.concat(chunks);
          if (status >= 200 && status < 300) {
            resolve(payload);
            return;
          }
          reject(new Error(`S3 storage: ${method} failed (HTTP ${status}).`));
        });
      },
    );
    request.setTimeout(60_000, () => {
      request.destroy(new Error("S3 storage: timeout exceeded."));
    });
    request.on("error", (error) => reject(error));
    request.end(body);
  });
}

export async function putS3Object(
  config: S3StorageConfig,
  objectKey: string,
  body: Buffer,
  contentType = "application/json",
) {
  await s3Request(config, "PUT", objectKey, body, contentType);
}

export function getS3Object(config: S3StorageConfig, objectKey: string) {
  return s3Request(config, "GET", objectKey);
}

export async function deleteS3Object(
  config: S3StorageConfig,
  objectKey: string,
) {
  await s3Request(config, "DELETE", objectKey);
}
