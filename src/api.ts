import {
  type PlayerCommand,
  type PlayerInfo,
  type SystemAction,
  type SystemSchedule,
  isVolumeCommand,
} from "./types";
import { isTauriDesktop } from "./utils";

const API_URL = () =>
  isTauriDesktop ? "http://localhost:1111" : "http://192.168.1.100:1111";

export function executeSystemAction({
  action,
  delay,
}: {
  action: SystemAction;
  delay: number;
}) {
  return fetch(`${API_URL()}/system/${action}`, {
    method: "post",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ delay }),
  });
}

export function cancelSystemAction({ action }: { action: SystemAction }) {
  return fetch(`${API_URL()}/system/${action}/cancel`);
}

export async function listSchedules() {
  const response = await fetch(`${API_URL()}/system/schedules`);
  const data = (await response.json()) as SystemSchedule[];

  return data.map((item) => ({
    ...item,
    date: new Date(item.date).toLocaleString(),
  }));
}

export async function listMediaPlayers() {
  const response = await fetch(`${API_URL()}/media-players`);
  const data = await response.json();

  return data as PlayerInfo[];
}

export function executeMediaPlayerAction({
  command,
  id,
}: {
  command: PlayerCommand;
  id: string;
}) {
  return fetch(`${API_URL()}/media-players/${id}/${command.type}`, {
    method: "post",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(isVolumeCommand(command) ? command.data : {}),
  });
}
