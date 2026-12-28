import ky from "ky";
import { getConnection, isLocal, setConnection, type WakeTarget } from "./connection";
import {
  isPlaybackRateCommand,
  isPositionCommand,
  isVolumeCommand,
  type MonitorChange,
  type PlayerCommand,
  type PresetContent,
  type SystemAction,
} from "./types";

function client() {
  const { address, key } = getConnection() ?? {};

  return ky.create({
    prefix: `http://${address}`,
    retry: 0,
    headers: {
      Accept: "application/json",
      Authorization: key ? `Bearer ${key}` : undefined,
    },
    hooks: {
      afterResponse: [
        ({ response }) => {
          if (response.status === 401) {
            forgetKey(key);
          }
        },
      ],
    },
  });
}

/** Goes back to pairing, unless the rejected key was already replaced. */
function forgetKey(rejected?: string) {
  const connection = getConnection();

  if (connection && connection.key === rejected) {
    setConnection({ address: connection.address, name: connection.name });
  }
}

export async function openEvents(signal: AbortSignal) {
  const { address, key, name } = getConnection() ?? {};
  const device = isLocal ? "This PC" : name;
  const query = device ? `?${new URLSearchParams({ device })}` : "";
  // ky clones responses for its hooks, and the unread clone would buffer the endless stream
  const response = await fetch(`http://${address}/events${query}`, {
    signal,
    headers: { Authorization: `Bearer ${key}` },
  });

  if (response.status === 401) {
    forgetKey(key);
  }

  if (!response.ok) {
    throw new Error(`Could not open the event stream: ${response.status}`);
  }

  return response;
}

export function pair({ code }: { code: string }) {
  return client().post("pair", { json: { code } }).json<{ key: string; wake?: WakeTarget }>();
}

interface ExecuteSystemActionInput {
  action: SystemAction;
  delay: number;
}

export function executeSystemAction({ action, delay }: ExecuteSystemActionInput) {
  return client().post(`system/state/${action}`, { json: { delay } }).text();
}

export function executeAfterTrack({ action, player }: { action: SystemAction; player: string }) {
  return client().post(`system/state/${action}/after-track`, { json: { player } }).text();
}

export function cancelSystemAction({ action }: { action: SystemAction }) {
  return client().get(`system/state/${action}/cancel`).text();
}

export function lockPc() {
  return client().post("system/lock").text();
}

export function changeGlobalVolume({ value }: { value: number }) {
  return client().post("system/volume", { json: { value } }).text();
}

export function mute(muted: boolean) {
  return client().post("system/mute", { json: { muted } }).text();
}

export function changeSoundOutput(name: string) {
  return client().post("system/output", { json: { name } }).text();
}

export function changeMonitor(id: string, change: MonitorChange) {
  return client()
    .post(`monitors/${encodeURIComponent(id)}`, { json: change })
    .text();
}

export function renameInput(id: string, code: number, name: string) {
  return client()
    .put(`monitors/${encodeURIComponent(id)}/inputs/${code}`, { json: { name } })
    .text();
}

export function createPreset(content: PresetContent) {
  return client().post("presets", { json: content }).text();
}

export function replacePreset(id: string, content: PresetContent) {
  return client().put(`presets/${id}`, { json: content }).text();
}

export function removePreset(id: string) {
  return client().delete(`presets/${id}`).text();
}

export function applyPreset(id: string) {
  return client().post(`presets/${id}/apply`, { timeout: 30_000 }).text();
}

interface ExecuteMediaPlayerActionInput {
  command: PlayerCommand;
  /** The player's unique name. */
  name: string;
}

export function loadCoverArt(name: string) {
  return client().get(`media-players/${name}/art`).blob();
}

export function executeMediaPlayerAction({ command, name }: ExecuteMediaPlayerActionInput) {
  return client().post(`media-players/${name}/${command.type}`, {
    json: isVolumeCommand(command) || isPositionCommand(command) || isPlaybackRateCommand(command) ? command.data : {},
  });
}
