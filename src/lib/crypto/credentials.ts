import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export type SecretBox = { cipher: string; iv: string; tag: string };

function key(): Buffer {
  const raw = process.env.CREDENTIALS_KEY || "";
  if (!raw) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("CREDENTIALS_KEY fehlt. Portal-Zugänge werden nicht im Klartext gespeichert.");
    }
    return createHash("sha256").update("powernexx-dev-only-key").digest();
  }
  return createHash("sha256").update(raw).digest();
}

export function credentialsKeyConfigured(): boolean {
  return Boolean(process.env.CREDENTIALS_KEY);
}

export function encryptSecret(plain: string): SecretBox {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { cipher: enc.toString("base64"), iv: iv.toString("base64"), tag: tag.toString("base64") };
}

export function decryptSecret(box: SecretBox): string {
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(box.iv, "base64"));
  decipher.setAuthTag(Buffer.from(box.tag, "base64"));
  const plain = Buffer.concat([decipher.update(Buffer.from(box.cipher, "base64")), decipher.final()]);
  return plain.toString("utf8");
}
