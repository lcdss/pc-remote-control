import { appInfo, platform, signal, Storage } from "nsh";
import { PcLink } from "pc-link";

export interface WakeTarget {
  mac: string;
  broadcast: string;
}

export interface Connection {
  address: string;
  key?: string;
  /** How the PC lists this device. */
  name?: string;
  /** What this device needs to turn the PC on. */
  wake?: WakeTarget;
}

const STORAGE_KEY = "connection";
const APP_ID = appInfo().id ?? "";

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
  const { address, key } = await PcLink.readLocal(APP_ID);
  setConnection({ address, key, name: "This PC" });
}

/** Keeps the address and the name for the next pairing. */
export function pairAgain() {
  const { address, name } = connection() as Connection;
  setConnection({ address, name });
}

/** Goes back to pairing, unless the rejected key was already replaced. */
export function forgetKey(rejected: string) {
  if (connection()?.key === rejected) {
    pairAgain();
  }
}

export function wake({ mac, broadcast }: WakeTarget) {
  return PcLink.wake(mac, broadcast);
}

/** Finds this device's PC on the local network, wherever its address is now. */
export function findPc(key: string) {
  return PcLink.find(APP_ID, key);
}

/** Addresses of PCs on the local network that show a pairing code. */
export function findPairablePcs() {
  return PcLink.findPairable(APP_ID);
}

export function normalizeAddress(input: string) {
  const host = input
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");

  return /:\d+$/.test(host) ? host : `${host}:${DEFAULT_PORT}`;
}
