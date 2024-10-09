import useSWRImmutable from "swr/immutable";
import { listMediaPlayers } from "../api";
import { PlayerControl } from "./player-control";

export function MediaPlayers() {
  const { data, error, isLoading } = useSWRImmutable("/media-players", listMediaPlayers, {
    refreshInterval: 250,
    dedupingInterval: 250,
    errorRetryInterval: 250,
  });

  if (isLoading) {
    return <div className="p-2 text-white">Loading media players...</div>;
  }

  if (error) {
    return <div className="p-2 text-white">Error: could not get media players</div>;
  }

  return (
    data && (
      <div className="grid grid-cols-1 gap-y-2">
        {data.map((player) => (
          <PlayerControl key={player.name} info={player} />
        ))}
      </div>
    )
  );
}
