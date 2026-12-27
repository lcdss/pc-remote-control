import { useState } from "react";
import { type Connection, isLocal, setConnection, type WakeTarget, wake } from "../connection";
import { isTauriMobile } from "../utils";
import { Button } from "./ui";

export function Unreachable({ connection }: { connection: Connection }) {
  const [message, setMessage] = useState(`Server can't be reached at ${connection.address}`);
  const target = connection.wake;

  const onWake = async (target: WakeTarget) => {
    try {
      await wake(target);
      setMessage("Waiting for the PC. Log in to continue.");
    } catch (err) {
      console.error(err);
      setMessage("Could not send the signal. Is this device on the home network?");
    }
  };

  return (
    <div className="flex flex-col gap-3 p-2 text-white">
      <span>{message}</span>
      {isTauriMobile && target && <Button onClick={() => onWake(target)}>Turn on</Button>}
      {!isLocal && <Button onClick={() => setConnection(null)}>Change address</Button>}
    </div>
  );
}
