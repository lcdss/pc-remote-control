import ky from "ky";
import { getConnection } from "./connection";
import {
  isPlaybackRateCommand,
  isPositionCommand,
  isVolumeCommand,
  type PlayerCommand,
  type PlayerInfo,
  type SystemAction,
  type SystemSchedule,
} from "./types";

function client() {
  return ky.create({
    prefix: `http://${getConnection()?.address}`,
    retry: 0,
    headers: {
      Accept: "application/json",
    },
  });
}

export function ping() {
  return client().get("").text();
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

export function getGlobalVolume() {
  return client().get("system/volume").json<{ value: number }>();
}

export function changeGlobalVolume({ value }: { value: number }) {
  return client().post("system/volume", { json: { value } }).text();
}

export function changeDisplayBrightness({ value }: { value: number }) {
  return client().post("system/display/brightness", { json: { value } }).text();
}

export async function listSchedules() {
  const data = await client().get("system/schedules").json<SystemSchedule[]>();

  return data.map((item) => ({
    ...item,
    date: new Date(item.date).toLocaleString(),
  }));
}

export function listMediaPlayers() {
  return client().get("media-players").json<PlayerInfo[]>();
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
