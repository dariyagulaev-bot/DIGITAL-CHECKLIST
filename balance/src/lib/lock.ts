import { sha256 } from './hash';
import { uid } from './id';

export async function hashPin(pin: string, salt = uid()) {
  return { salt, hash: await sha256(`${salt}:${pin}`) };
}
export async function checkPin(pin: string, salt: string, hash: string) {
  return (await sha256(`${salt}:${pin}`)) === hash;
}

const rand = (n: number) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return a; };
const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/** Face ID / fingerprint via WebAuthn (platform authenticator). A local unlock gate, not encryption. */
export async function biometricAvailable() {
  try {
    return !!window.PublicKeyCredential && window.isSecureContext &&
      await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch { return false; }
}

export async function registerBiometric(): Promise<string> {
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: rand(32),
      rp: { name: 'BALANCE' },
      user: { id: rand(16), name: 'balance', displayName: 'BALANCE' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60000
    }
  }) as PublicKeyCredential | null;
  if (!cred) throw new Error('cancelled');
  return b64(cred.rawId);
}

export async function verifyBiometric(id: string): Promise<boolean> {
  try {
    const res = await navigator.credentials.get({
      publicKey: { challenge: rand(32), allowCredentials: [{ type: 'public-key', id: unb64(id) }], userVerification: 'required', timeout: 60000 }
    });
    return !!res;
  } catch { return false; }
}
