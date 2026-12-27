import { useState } from "react";
import { type PairingCode, resetAccess, startPairing } from "../connection";
import { Button } from "./ui";

export function Access() {
  const [pairing, setPairing] = useState<PairingCode | null>(null);

  const onReset = async () => {
    await resetAccess();
    setPairing(null);
  };

  return (
    <div className="p-2">
      <div className="grid grid-cols-2 gap-1">
        <Button onClick={async () => setPairing(await startPairing())}>Pair device</Button>
        <Button onClick={onReset}>Reset access</Button>
      </div>
      {pairing && (
        <p>
          On the other device, connect to <strong>{pairing.address ?? "this PC's address"}</strong> and type{" "}
          <strong className="text-2xl text-rose-200">{pairing.code}</strong>. The code works once, for 2 minutes.
        </p>
      )}
    </div>
  );
}
