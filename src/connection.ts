import { invoke } from "@tauri-apps/api/core";
import { useSyncExternalStore } from "react";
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
const DEFAULT_PORT = 1111;

const listeners = new Set<() => void>();

let current = readSaved();

/** Whether the server runs in this same app, as on the PC. */
export let isLocal = false;

function readSaved(): Connection | null {
  const saved = localStorage.getItem(STORAGE_KEY);

  return saved ? JSON.parse(saved) : null;
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

export async function loadLocalConnection() {
  if (!isTauriDesktop) {
    return;
  }

  current = await invoke<Connection>("local_connection");
  isLocal = true;
}

export function wake({ mac, broadcast }: WakeTarget) {
  return invoke<void>("wake", { mac, broadcast });
}

/** Finds this device's PC on the local network, wherever its address is now. */
export function findPc(key: string) {
  return invoke<string | null>("find_pc", { key });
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

  if (!isLocal) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(connection));
  }

  for (const listener of listeners) {
    listener();
  }
}

export function useConnection() {
  return useSyncExternalStore(subscribe, getConnection);
}

export function normalizeAddress(input: string) {
  const host = input
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");

  return /:\d+$/.test(host) ? host : `${host}:${DEFAULT_PORT}`;
}
