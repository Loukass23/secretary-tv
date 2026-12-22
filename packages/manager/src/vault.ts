import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const IV = 12;
const TAG = 16;

/**
 * Encrypts what the database keeps of other services (Nuvio sessions, backups) with AES-256-GCM. The key comes from
 * MANAGER_SECRET, which is never in the database, so a copy of the file alone gives nothing away. `context` names the
 * row: a value moved to another row does not open.
 */
export function createVault(secret: string) {
  const key = Buffer.from(hkdfSync("sha256", secret, "secretary-manager", "vault:v1", 32));
  return {
    seal(data: string | Uint8Array, context: string): Uint8Array {
      const iv = randomBytes(IV);
      const c = createCipheriv("aes-256-gcm", key, iv);
      c.setAAD(Buffer.from(context));
      const body = Buffer.concat([c.update(data), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), body]);
    },
    /** Throws when the secret, the context or a byte differs. */
    open(box: Uint8Array, context: string): Buffer {
      const b = Buffer.from(box);
      const d = createDecipheriv("aes-256-gcm", key, b.subarray(0, IV), { authTagLength: TAG });
      d.setAAD(Buffer.from(context));
      d.setAuthTag(b.subarray(IV, IV + TAG));
      return Buffer.concat([d.update(b.subarray(IV + TAG)), d.final()]);
    },
  };
}

export type Vault = ReturnType<typeof createVault>;
