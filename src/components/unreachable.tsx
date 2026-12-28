import { useEffect, useState } from "react";
import { type Connection, findPc, getConnection, isLocal, setConnection, type WakeTarget, wake } from "../connection";
import { isTauriMobile } from "../utils";
import { Button } from "./ui";

const SEARCH_INTERVAL = 5_000;

/** Follows the PC when the router gives it another address. */
function usePcSearch(connection: Connection) {
  useEffect(() => {
    const { address, key } = connection;

    if (!isTauriMobile || !key) {
      return;
    }

    const search = async () => {
      const found = await findPc(key).catch(console.error);

      if (found && found !== address && getConnection() === connection) {
        setConnection({ ...connection, address: found });
      }
    };

    void search();
    const timer = setInterval(search, SEARCH_INTERVAL);

    return () => clearInterval(timer);
  }, [connection]);
}

interface UnreachableProps {
  connection: Connection;
  onChangeAddress: () => void;
}

export function Unreachable({ connection, onChangeAddress }: UnreachableProps) {
  const [message, setMessage] = useState(`Server can't be reached at ${connection.address}`);
  const target = connection.wake;

  usePcSearch(connection);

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
      {!isLocal && <Button onClick={onChangeAddress}>Change address</Button>}
    </div>
  );
}
