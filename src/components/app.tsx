import { useEffect, useState } from "react";
import { ping } from "../api";
import { MediaPlayers } from "./media-players";
import { Schedule } from "./schedule";

export function App() {
  const [isServerAlive, setIsServerAlive] = useState<boolean | undefined>(undefined);

  useEffect(() => {
    const id = setInterval(() => {
      ping()
        .then(() => {
          setIsServerAlive(true);
        })
        .catch(() => {
          setIsServerAlive(false);
        });
    }, 1000);

    return () => clearInterval(id);
  }, []);

  if (isServerAlive === undefined) {
    return <div className="p-2 text-white">Waiting for server...</div>;
  }

  if (!isServerAlive) {
    return <div className="p-2 text-white">Server can't be reached</div>;
  }

  return (
    <div className="p-2 text-white">
      <h2 className="m-0 mb-2">System</h2>
      <div className="mb-5 border-1 border-light-700 border-solid p-2">
        <Schedule />
      </div>
      <h2 className="m-0 mb-2">Media Players</h2>
      <div className="border-1 border-light-700 border-solid p-2">
        <MediaPlayers />
      </div>
    </div>
  );
}
