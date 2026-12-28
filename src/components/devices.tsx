import type { Device } from "../types";

const CONNECTED_AT = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "short" });

export function Devices({ devices }: { devices: Device[] }) {
  return (
    <div className="p-2">
      <h3 className="m-0 mb-2">Connected devices</h3>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {devices.map(({ id, name, address, connectedAt }) => (
          <li key={id}>
            <strong>{name ?? "Unnamed device"}</strong>
            {address && ` · ${address}`} · connected since {CONNECTED_AT.format(connectedAt)}
          </li>
        ))}
      </ul>
    </div>
  );
}
