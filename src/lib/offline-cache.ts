import type { StudentOrderItem } from "@/components/student/types";

const LS_KEY = "uniway_offline_active_trips_v1";
const IDB_NAME = "uniway_offline_db";
const IDB_STORE = "active_trips";

export interface OfflineTripsSnapshot {
  userId: string;
  userName: string;
  savedAt: string;
  trips: StudentOrderItem[];
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Persists active student trips (tracking codes, slot codes, QR/OTP, locker addresses)
 * into both localStorage (sync read) and IndexedDB (durable backup) for offline subway/tunnel usage.
 */
export async function saveOfflineActiveTrips(
  userId: string,
  userName: string,
  trips: StudentOrderItem[]
): Promise<void> {
  if (typeof window === "undefined") return;
  const snapshot: OfflineTripsSnapshot = {
    userId,
    userName,
    savedAt: new Date().toISOString(),
    trips,
  };

  try {
    window.localStorage.setItem(LS_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota errors
  }

  const db = await openOfflineDb();
  if (!db) return;
  try {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put(snapshot, "latest");
  } catch {
    // ignore IDB write errors
  }
}

export function loadOfflineActiveTripsSync(): OfflineTripsSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineTripsSnapshot;
    if (!parsed || !Array.isArray(parsed.trips)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function loadOfflineActiveTripsAsync(): Promise<OfflineTripsSnapshot | null> {
  const fromLs = loadOfflineActiveTripsSync();
  if (fromLs) return fromLs;

  const db = await openOfflineDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get("latest");
      req.onsuccess = () => resolve((req.result as OfflineTripsSnapshot) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}
