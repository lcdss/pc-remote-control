import { cleanup, signal } from "nsh";
import { connection, findPairablePcs, findPc, isLocal, setConnection } from "./connection";
import { showMessage } from "./messages";

const SEARCH_INTERVAL = 5_000;
/** After a search, which itself takes 2 seconds. */
const PAIRABLE_PAUSE = 500;
/** When a search that found nothing deserves a hint. */
const SLOW_AFTER = 10_000;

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

/** Keeps looking for PCs that show a pairing code, for as long as the component is mounted. */
export function createPairablePcs() {
  const found = signal<string[]>([]);
  const isSlow = signal(false);
  const slowTimer = setTimeout(() => isSlow.set(true), SLOW_AFTER);
  let isOver = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const search = async () => {
    // Without a network it fails, and the next search can work
    const addresses = await findPairablePcs().catch(() => []);

    if (!isOver) {
      found.set(addresses);
      timer = setTimeout(() => void search(), PAIRABLE_PAUSE);
    }
  };

  void search();
  cleanup(() => {
    isOver = true;
    clearTimeout(timer);
    clearTimeout(slowTimer);
  });

  return { found, isSlow };
}
