import { cleanup, signal } from "nsh";
import { connection, type FoundPc, findPairablePc, findPc, isLocal, setConnection } from "./connection";
import { showMessage } from "./messages";

const SEARCH_INTERVAL = 5_000;
/** After a search, which itself takes 2 seconds. */
const PAIRABLE_PAUSE = 500;
/** How many searches without an answer deserve a hint. */
const HINT_AFTER = 2;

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

/** Keeps looking for PCs to pair with, for as long as the component is mounted. */
export function createPairablePcs() {
  const found = signal<FoundPc[]>([]);
  const emptySearches = signal(0);
  let isOver = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const show = (pcs: FoundPc[]) => {
    if (!isOver) {
      found.set(pcs.toSorted((one, other) => one.address.localeCompare(other.address)));
    }
  };

  const search = async () => {
    const answered: FoundPc[] = [];

    while (!isOver) {
      // Without a network it fails, and the next search can work
      const pc = await findPairablePc(answered.map(({ address }) => address)).catch(() => null);

      if (!pc) {
        break;
      }

      answered.push(pc);
      const earlier = found().filter(({ address }) => address !== pc.address);
      show([...earlier, pc]);
    }

    if (isOver) {
      return;
    }

    // Without the ones that didn't answer this time
    show(answered);
    emptySearches.set(answered.length > 0 ? 0 : emptySearches() + 1);
    timer = setTimeout(() => void search(), PAIRABLE_PAUSE);
  };

  void search();
  cleanup(() => {
    isOver = true;
    clearTimeout(timer);
  });

  return { found, needsHint: () => emptySearches() >= HINT_AFTER };
}
