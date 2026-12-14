import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function encryptionKey() {
  const encoded = process.env.CRM_MAIL_CREDENTIALS_KEY?.trim();
  if (!encoded) return null;
  const key = Buffer.from(encoded, "base64");
  return key.length === 32 && key.toString("base64") === encoded ? key : null;
}

export function isCrmMailCredentialEncryptionConfigured() {
  return encryptionKey() !== null;
}

export function encryptCrmMailCredential(value: string) {
  const key = encryptionKey();
  if (!key) throw new Error("CRM_MAIL_CREDENTIALS_KEY must be a base64-encoded 32-byte key.");

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), encrypted.toString("base64")].join(".");
}

export function decryptCrmMailCredential(value: string) {
  const key = encryptionKey();
  if (!key) throw new Error("CRM_MAIL_CREDENTIALS_KEY must be a base64-encoded 32-byte key.");

  const [version, encodedIv, encodedTag, encodedCiphertext, ...extra] = value.split(".");
  if (version !== "v1" || !encodedIv || !encodedTag || !encodedCiphertext || extra.length) {
    throw new Error("Stored CRM mailbox credential has an unsupported format.");
  }

  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(encodedIv, "base64"));
  decipher.setAuthTag(Buffer.from(encodedTag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(encodedCiphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}
