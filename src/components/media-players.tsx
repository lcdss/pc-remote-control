import type { PlayerInfo } from "../types";
import { PlayerControl } from "./player-control";

export function MediaPlayers({ players }: { players: PlayerInfo[] }) {
  return (
    <div className="grid grid-cols-1 gap-y-2">
      {players.map((player) => (
        <PlayerControl key={player.name} info={player} />
      ))}
    </div>
  );
}
