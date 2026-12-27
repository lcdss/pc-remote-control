import useSWR from "swr";
import { ping } from "../api";
import { type Connection, isLocal, useConnection } from "../connection";
import { Access } from "./access";
import { Connect } from "./connect";
import { DisplayBrightness } from "./display-brightness";
import { DisplayInputSource } from "./display-input-source";
import { GlobalVolume } from "./global-volume";
import { MediaPlayers } from "./media-players";
import { Pair } from "./pair";
import { Schedule } from "./schedule";
import { Unreachable } from "./unreachable";

const RETRY_INTERVAL = 3000;

export function App() {
  const connection = useConnection();

  if (!connection) {
    return <Connect />;
  }

  if (!connection.key) {
    return <Pair address={connection.address} />;
  }

  return <Remote key={connection.address} connection={connection} />;
}

function Remote({ connection }: { connection: Connection }) {
  const { error, isLoading } = useSWR(["/", connection.address], ping, {
    refreshInterval: 5000,
    dedupingInterval: 5000,
    // swr's own retry backs off for minutes, longer than the PC takes to boot
    onErrorRetry: (_error, _key, _config, revalidate, options) => {
      setTimeout(() => revalidate(options), RETRY_INTERVAL);
    },
  });

  if (isLoading) {
    return <div className="p-2 text-white">Waiting for server...</div>;
  }

  if (error) {
    return <Unreachable connection={connection} />;
  }

  return (
    <div className="p-2 text-white">
      <h2 className="m-0 mb-2">System</h2>
      <div className="border-light-700 mb-5 border-1 border-solid p-2">
        <Schedule />
        <DisplayInputSource />
        <DisplayBrightness />
        <GlobalVolume />
      </div>
      <h2 className="m-0 mb-2">Media Players</h2>
      <div className="border-light-700 border-1 border-solid p-2">
        <MediaPlayers />
      </div>
      {isLocal && (
        <>
          <h2 className="mt-5 mb-2">Access</h2>
          <div className="border-light-700 border-1 border-solid p-2">
            <Access />
          </div>
        </>
      )}
    </div>
  );
}
