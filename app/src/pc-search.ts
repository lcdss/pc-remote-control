import { cleanup } from "nsh";
import { connection, findPc, isLocal, setConnection } from "./connection";
import { showMessage } from "./messages";

const SEARCH_INTERVAL = 5_000;

/** Follows the PC when the router gives it another address, for as long as the component is mounted. */
export function searchPc() {
  if (isLocal) {
    return;
  }

  let isSearching = false;

  const search = async () => {
    const target = connection();

    if (isSearching || !target?.key) {
      return;
    }

    isSearching = true;
    const found = await findPc(target.key).catch(console.error);
    isSearching = false;

    if (found && found !== target.address && connection() === target) {
      setConnection({ ...target, address: found });
      showMessage(`Found the PC at ${found}`);
    }
  };

  void search();
  const timer = setInterval(() => void search(), SEARCH_INTERVAL);
  cleanup(() => clearInterval(timer));
}
