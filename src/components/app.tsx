import useSWRImmutable from "swr/immutable";
import { ping } from "../api";
import { isLocal, setConnection, useConnection } from "../connection";
import { Access } from "./access";
import { Connect } from "./connect";
import { DisplayBrightness } from "./display-brightness";
import { DisplayInputSource } from "./display-input-source";
import { GlobalVolume } from "./global-volume";
import { MediaPlayers } from "./media-players";
import { Pair } from "./pair";
import { Schedule } from "./schedule";
import { Button } from "./ui";

export function App() {
  const connection = useConnection();

  if (!connection) {
    return <Connect />;
  }

  if (!connection.key) {
    return <Pair address={connection.address} />;
  }

  return <Remote key={connection.address} address={connection.address} />;
}

function Remote({ address }: { address: string }) {
  const { error, isLoading } = useSWRImmutable(["/", address], ping, {
    refreshInterval: 5000,
    dedupingInterval: 5000,
    errorRetryInterval: 5000,
  });

  if (isLoading) {
    return <div className="p-2 text-white">Waiting for server...</div>;
  }

  if (error) {
    return (
      <div className="flex flex-col gap-3 p-2 text-white">
        <span>Server can't be reached at {address}</span>
        {!isLocal && <Button onClick={() => setConnection(null)}>Change address</Button>}
      </div>
    );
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
