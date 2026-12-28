import { useState } from "react";
import { lockPc } from "../api";
import { type Connection, isLocal, useConnection } from "../connection";
import { useRemoteState } from "../events";
import { Access } from "./access";
import { Connect } from "./connect";
import { Devices } from "./devices";
import { MediaPlayers } from "./media-players";
import { Monitors } from "./monitors";
import { Pair } from "./pair";
import { Presets } from "./presets";
import { Schedule } from "./schedule";
import { SoundControl } from "./sound-control";
import { Button } from "./ui";
import { Unreachable } from "./unreachable";

export function App() {
  const connection = useConnection();
  const [changingAddress, setChangingAddress] = useState(false);
  const onChangeAddress = () => setChangingAddress(true);

  if (!connection || changingAddress) {
    return <Connect connection={connection} onConnect={() => setChangingAddress(false)} />;
  }

  if (!connection.key) {
    return <Pair address={connection.address} name={connection.name} onChangeAddress={onChangeAddress} />;
  }

  return <Remote key={connection.address} connection={connection} onChangeAddress={onChangeAddress} />;
}

interface RemoteProps {
  connection: Connection;
  onChangeAddress: () => void;
}

function Remote({ connection, onChangeAddress }: RemoteProps) {
  const { status, players, sound, schedules, monitors, presets, devices } = useRemoteState(connection);

  if (status === "connecting") {
    return <div className="p-2 text-white">Waiting for server...</div>;
  }

  if (status === "unreachable") {
    return <Unreachable connection={connection} onChangeAddress={onChangeAddress} />;
  }

  return (
    <div className="p-2 text-white">
      <h2 className="m-0 mb-2">System</h2>
      <div className="border-light-700 mb-5 border-1 border-solid p-2">
        <Schedule schedules={schedules} players={players} />
        <div className="grid p-2">
          <Button onClick={lockPc}>Lock</Button>
        </div>
        {sound && <SoundControl sound={sound} />}
      </div>
      {monitors.length > 0 && (
        <>
          <h2 className="m-0 mb-2">Monitors</h2>
          <div className="border-light-700 mb-5 flex flex-col gap-2 border-1 border-solid p-2">
            <Presets presets={presets} monitors={monitors} />
            <Monitors monitors={monitors} />
          </div>
        </>
      )}
      <h2 className="m-0 mb-2">Media Players</h2>
      <div className="border-light-700 border-1 border-solid p-2">
        <MediaPlayers players={players} />
      </div>
      {isLocal && (
        <>
          <h2 className="mt-5 mb-2">Access</h2>
          <div className="border-light-700 border-1 border-solid p-2">
            <Access />
            <Devices devices={devices} />
          </div>
        </>
      )}
    </div>
  );
}
