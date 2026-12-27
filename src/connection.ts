import { invoke, isTauri } from "@tauri-apps/api/core";
import { useSyncExternalStore } from "react";

export interface Connection {
  address: string;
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
  const local = isTauri() ? await invoke<Connection | null>("local_connection") : null;

  if (local) {
    isLocal = true;
    current = local;
  }
}

export function getConnection() {
  return current;
}

export function setConnection(connection: Connection | null) {
  current = connection;

  if (connection) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(connection));
  } else {
    localStorage.removeItem(STORAGE_KEY);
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
