import { appInfo, platform, signal, Storage } from "nsh";
import { type FoundPc, PcLink, type WakeTarget } from "pc-link";

export interface Connection {
  address: string;
  key?: string;
  /** The fingerprint of the certificate that proves this is the PC. Comes with the key. */
  certificate?: string;
  /** How the PC lists this device. */
  name?: string;
  /** What this device needs to turn the PC on. */
  wake?: WakeTarget;
}

/** A PC to pair with. */
export type { FoundPc, WakeTarget };

const STORAGE_KEY = "connection";
const DEFAULT_NAME = "My phone";
const APP_ID = appInfo().id ?? "";

/** How often the message that turns the PC on is sent, in case one gets lost. */
export const WAKE_INTERVAL = 5_000;

/** Whether the service runs on this same PC. */
export const isLocal = platform.os === "linux";
export const DEFAULT_PORT = PcLink.port(APP_ID);

export const connection = signal<Connection | null>(isLocal ? null : await readSaved());

async function readSaved(): Promise<Connection | null> {
  const saved = await Storage.getItem(STORAGE_KEY);

  return saved ? JSON.parse(saved) : null;
}

export function setConnection(next: Connection) {
  connection.set(next);

  if (!isLocal) {
    void Storage.setItem(STORAGE_KEY, JSON.stringify(next));
  }
}

export function startService() {
  return PcLink.startService(APP_ID);
}

/** Reads the service's key, which changes when access is reset. */
export async function readLocalConnection() {
  const { address, key, certificate } = await PcLink.readLocal(APP_ID);
  setConnection({ address, key, certificate, name: "This PC" });
}

/** What the PC calls this device. */
export const deviceName = () => connection()?.name ?? DEFAULT_NAME;

export function renameDevice(name: string) {
  setConnection({ ...(connection() as Connection), name });
}

/** Goes back to the search, unless the rejected key was already replaced. */
export function forgetKey(rejected: string) {
  const { address, key, name } = connection() as Connection;

  if (key === rejected) {
    // The next pairing starts with the same name
    setConnection({ address, name });
  }
}

export function wake({ mac, broadcast }: WakeTarget) {
  return PcLink.wake(mac, broadcast);
}

/** Finds this device's PC on the local network, wherever its address is now. */
export function findPc(key: string) {
  return PcLink.find(APP_ID, key);
}

/** The first PC on the local network to answer, other than the known addresses. */
export function findPairablePc(known: string[]) {
  return PcLink.findPairable(APP_ID, known);
}

export function normalizeAddress(input: string) {
  const host = input
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");

  return /:\d+$/.test(host) ? host : `${host}:${DEFAULT_PORT}`;
}
