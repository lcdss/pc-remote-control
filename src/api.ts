import ky from "ky";
import {
  type PlayerCommand,
  type PlayerInfo,
  type SystemAction,
  type SystemSchedule,
  isPlaybackRateCommand,
  isPositionCommand,
  isVolumeCommand,
} from "./types";

const client = ky.create({
  prefixUrl: "http://192.168.1.100:1111",
  retry: 0,
  headers: {
    Accept: "application/json",
  },
});

export function ping() {
  return client.get("").json();
}

interface ExecuteSystemActionInput {
  action: SystemAction;
  delay: number;
}

export function executeSystemAction({ action, delay }: ExecuteSystemActionInput) {
  return client.post(`system/state/${action}`, { json: { delay } }).json();
}

export function cancelSystemAction({ action }: { action: SystemAction }) {
  return client.get(`system/state/${action}/cancel`).json();
}

export function switchDisplayInputSource({ source }: { source: string }) {
  return client.post("system/display/source/switch", { json: { source } }).json();
}

export function getGlobalVolume() {
  return client.get("system/volume").json<{ value: number }>();
}

export function changeGlobalVolume({ value }: { value: number }) {
  return client.post("system/volume", { json: { value } }).json();
}

export function listSchedules() {
  return client
    .get("system/schedules")
    .json<SystemSchedule[]>()
    .then((data) => {
      return data.map((item) => ({
        ...item,
        date: new Date(item.date).toLocaleString(),
      }));
    });
}

export function listMediaPlayers() {
  return client.get("media-players").json<PlayerInfo[]>();
}

interface ExecuteMediaPlayerActionInput {
  command: PlayerCommand;
  id: string;
}

export function executeMediaPlayerAction({ command, id }: ExecuteMediaPlayerActionInput) {
  return client.post(`media-players/${id}/${command.type}`, {
    json: isVolumeCommand(command) || isPositionCommand(command) || isPlaybackRateCommand(command) ? command.data : {},
  });
}
