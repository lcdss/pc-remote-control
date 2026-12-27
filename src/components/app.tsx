import useSWRImmutable from "swr/immutable";
import { ping } from "../api";
import { DisplayInputSource } from "./display-input-source";
import { GlobalVolume } from "./global-volume";
import { MediaPlayers } from "./media-players";
import { Schedule } from "./schedule";
import { DisplayBrightness } from "./display-brightness"

export function App() {
  const { error, isLoading } = useSWRImmutable("/", ping, {
    refreshInterval: 5000,
    dedupingInterval: 5000,
    errorRetryInterval: 5000,
  });

  if (isLoading) {
    return <div className="p-2 text-white">Waiting for server...</div>;
  }

  if (error) {
    return <div className="p-2 text-white">Server can't be reached</div>;
  }

  return (
    <div className="p-2 text-white">
      <h2 className="m-0 mb-2">System</h2>
      <div className="mb-5 border-1 border-light-700 border-solid p-2">
        <Schedule />
        <DisplayInputSource />
        <DisplayBrightness />
        <GlobalVolume />
      </div>
      <h2 className="m-0 mb-2">Media Players</h2>
      <div className="border-1 border-light-700 border-solid p-2">
        <MediaPlayers />
      </div>
    </div>
  );
}
