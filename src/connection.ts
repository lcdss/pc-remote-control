import { invoke } from "@tauri-apps/api/core";
import { createSignal } from "solid-js";
import { isTauriDesktop } from "./utils";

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

export interface PairingCode {
  code: string;
  address: string | null;
}

const STORAGE_KEY = "connection";
export const DEFAULT_PORT = 1111;

// Requests need the new connection before the signal's next flush
let current = readSaved();
const [connection, writeConnection] = createSignal<Connection | null>(current);

/** Whether the server runs in this same app, as on the PC. */
export let isLocal = false;

export { connection };

function readSaved(): Connection | null {
  const saved = localStorage.getItem(STORAGE_KEY);

  return saved ? JSON.parse(saved) : null;
}

export async function loadLocalConnection() {
  if (!isTauriDesktop) {
    return;
  }

  isLocal = true;
  setConnection(await invoke<Connection>("local_connection"));
}

export function wake({ mac, broadcast }: WakeTarget) {
  return invoke<void>("wake", { mac, broadcast });
}

/** Finds this device's PC on the local network, wherever its address is now. */
export function findPc(key: string) {
  return invoke<string | null>("find_pc", { key });
}

/** The address other devices use to reach this PC. */
export function readPcAddress() {
  return invoke<string | null>("pc_address");
}

export function startPairing() {
  return invoke<PairingCode>("start_pairing");
}

/** Disconnects every paired device. This window gets the new key right away. */
export async function resetAccess() {
  setConnection(await invoke<Connection>("reset_access"));
}

export function getConnection() {
  return current;
}

export function setConnection(connection: Connection) {
  current = connection;
  writeConnection(connection);

  if (!isLocal) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(connection));
  }
}

export function normalizeAddress(input: string) {
  const host = input
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");

  return /:\d+$/.test(host) ? host : `${host}:${DEFAULT_PORT}`;
}
