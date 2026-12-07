
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const MASTER_SECRET = import.meta.env.VITE_ENC_SECRET as string | undefined;
const IV_LENGTH = 12;                       
const FORMAT_VERSION = 1;

const keyCache = new Map<string, CryptoKey>();

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  return btoa(binary);
}

function fromBase64(text: string) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

async function getKey(uid: string): Promise<CryptoKey> {
  if (!MASTER_SECRET) {
    throw new Error("مفتاح التشفير غير مضبوط (VITE_ENC_SECRET)");
  }
  const cached = keyCache.get(uid);
  if (cached) return cached;

  const material = await crypto.subtle.importKey(
    "raw", encoder.encode(MASTER_SECRET), "HKDF", false, ["deriveKey"]
  );
  const key = await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encoder.encode("rihal-ticket-encryption-v1"),
      info: encoder.encode(uid),
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
  keyCache.set(uid, key);
  return key;
}

async function encryptText(plain: string, uid: string): Promise<string> {
  const key = await getKey(uid);
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(uid) },
    key,
    encoder.encode(plain)
  );
  return `${toBase64(iv)}.${toBase64(new Uint8Array(cipher))}`;
}

async function decryptText(payload: string, uid: string): Promise<string> {
  const [ivPart, dataPart] = payload.split(".");
  if (!ivPart || !dataPart) throw new Error("Invalid encrypted payload");
  const key = await getKey(uid);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(ivPart), additionalData: encoder.encode(uid) },
    key,
    fromBase64(dataPart)
  );
  return decoder.decode(plain);
}


export async function encryptTicket(ticket: Record<string, any>, uid: string): Promise<Record<string, any>> {
  const { createdAt, status, ...sensitive } = ticket;
  const enc = await encryptText(JSON.stringify(sensitive), uid);
  return { createdAt, status, enc, v: FORMAT_VERSION };
}

export async function decryptTicket(stored: Record<string, any>, uid: string): Promise<Record<string, any>> {
  if (!stored || typeof stored.enc !== "string") return stored;

  try {
    const data = JSON.parse(await decryptText(stored.enc, uid));
    return { ...data, createdAt: stored.createdAt, status: stored.status };
  } catch {
    return {
      passengerName: "(تعذّر فك التشفير)", passengerEmail: "",
      from: "-", to: "-", date: "", seatClass: "", passengers: 0,
      departureTime: "", arrivalTime: "", trainNumber: "", price: 0,
      createdAt: stored.createdAt, status: stored.status,
    };
  }
}