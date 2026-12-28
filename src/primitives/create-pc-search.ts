import { createEffect } from "solid-js";
import { type Connection, findPc, getConnection, setConnection } from "../connection";
import { showMessage } from "../messages";
import { isTauriMobile } from "../utils";

const SEARCH_INTERVAL = 5_000;

/** Follows the PC when the router gives it another address. */
export function createPcSearch(connection: () => Connection) {
  createEffect(
    () => connection(),
    (connection) => {
      const { address, key } = connection;

      if (!isTauriMobile || !key) {
        return;
      }

      const search = async () => {
        const found = await findPc(key).catch(console.error);

        if (found && found !== address && getConnection() === connection) {
          setConnection({ ...connection, address: found });
          showMessage(`Found the PC at ${found}`);
        }
      };

      void search();
      const timer = setInterval(() => void search(), SEARCH_INTERVAL);

      return () => clearInterval(timer);
    },
  );
}
