import ky from "ky";
import { getConnection, setConnection, type WakeTarget } from "./connection";
import {
  isPlaybackRateCommand,
  isPositionCommand,
  isVolumeCommand,
  type PlayerCommand,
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
    setConnection({ address: connection.address });
  }
}

export async function openEvents(signal: AbortSignal) {
  const { address, key } = getConnection() ?? {};
  // ky clones responses for its hooks, and the unread clone would buffer the endless stream
  const response = await fetch(`http://${address}/events`, { signal, headers: { Authorization: `Bearer ${key}` } });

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

export function cancelSystemAction({ action }: { action: SystemAction }) {
  return client().get(`system/state/${action}/cancel`).text();
}

export function switchDisplayInputSource({ source }: { source: string }) {
  return client().post("system/display/source/switch", { json: { source } }).text();
}

export function changeGlobalVolume({ value }: { value: number }) {
  return client().post("system/volume", { json: { value } }).text();
}

export function getDisplayBrightness() {
  return client().get("system/display/brightness").json<{ value: number }>();
}

export function changeDisplayBrightness({ value }: { value: number }) {
  return client().post("system/display/brightness", { json: { value } }).text();
}

interface ExecuteMediaPlayerActionInput {
  command: PlayerCommand;
  id: string;
}

export function executeMediaPlayerAction({ command, id }: ExecuteMediaPlayerActionInput) {
  return client().post(`media-players/${id}/${command.type}`, {
    json: isVolumeCommand(command) || isPositionCommand(command) || isPlaybackRateCommand(command) ? command.data : {},
  });
}
