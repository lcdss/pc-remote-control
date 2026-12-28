import { type Connection, isLocal, useConnection } from "../connection";
import { useRemoteState } from "../events";
import { Access } from "./access";
import { Connect } from "./connect";
import { DisplayBrightness } from "./display-brightness";
import { DisplayInputSource } from "./display-input-source";
import { GlobalVolume } from "./global-volume";
import { MediaPlayers } from "./media-players";
import { Pair } from "./pair";
import { Schedule } from "./schedule";
import { Unreachable } from "./unreachable";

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
  const { status, players, volume, schedules } = useRemoteState(connection);

  if (status === "connecting") {
    return <div className="p-2 text-white">Waiting for server...</div>;
  }

  if (status === "unreachable") {
    return <Unreachable connection={connection} />;
  }

  return (
    <div className="p-2 text-white">
      <h2 className="m-0 mb-2">System</h2>
      <div className="border-light-700 mb-5 border-1 border-solid p-2">
        <Schedule schedules={schedules} />
        <DisplayInputSource />
        <DisplayBrightness />
        {volume !== null && <GlobalVolume value={volume} />}
      </div>
      <h2 className="m-0 mb-2">Media Players</h2>
      <div className="border-light-700 border-1 border-solid p-2">
        <MediaPlayers players={players} />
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
