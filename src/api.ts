import ky from "ky";
import { type PlayerCommand, type PlayerInfo, type SystemAction, type SystemSchedule, isVolumeCommand } from "./types";

const client = ky.create({
  prefixUrl: "http://localhost:1111",
  headers: {
    Accept: "application/json",
  },
  timeout: 3000,
});

export function ping() {
  return client.get("");
}

interface ExecuteSystemActionInput {
  action: SystemAction;
  delay: number;
}

export function executeSystemAction({ action, delay }: ExecuteSystemActionInput) {
  return client.post(`system/${action}`, { json: { delay } }).json();
}

export function cancelSystemAction({ action }: { action: SystemAction }) {
  return client.get(`system/${action}/cancel`).json();
}

export async function listSchedules() {
  const data = await client.get("system/schedules").json<SystemSchedule[]>();

  return data.map((item) => ({
    ...item,
    date: new Date(item.date).toLocaleString(),
  }));
}

export async function listMediaPlayers() {
  return client.get("media-players").json<PlayerInfo[]>();
}

interface ExecuteMediaPlayerActionInput {
  command: PlayerCommand;
  id: string;
}

export function executeMediaPlayerAction({ command, id }: ExecuteMediaPlayerActionInput) {
  return client.post(`media-players/${id}/${command.type}`, {
    json: isVolumeCommand(command) ? command.data : {},
  });
}
