const encoder = new TextEncoder()

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0))

async function importKey(secret: string | undefined): Promise<CryptoKey | null> {
  if (!secret) return null
  let raw: Uint8Array
  try {
    raw = fromBase64(secret)
  } catch {
    return null
  }
  if (raw.length !== 32) return null
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function encryptKey(secret: string | undefined, userId: string, plain: string) {
  const key = await importKey(secret)
  if (!key) return null
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(userId) }, key, encoder.encode(plain))
  return { cipher: toBase64(new Uint8Array(cipher)), iv: toBase64(iv) }
}

export async function decryptKey(secret: string | undefined, userId: string, stored: { cipher: string; iv: string }) {
  const key = await importKey(secret)
  if (!key) return null
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(stored.iv), additionalData: encoder.encode(userId) },
      key,
      fromBase64(stored.cipher),
    )
    return new TextDecoder().decode(plain)
  } catch {
    return null
  }
}
