import { switchDisplayInputSource } from "../api";
import { Button } from "./ui";

export function DisplayInputSource() {
  return (
    <div className="p-2">
      <fieldset className="inline-block border-none">
        <label className="mr-1" htmlFor="source">
          Input Source:{" "}
        </label>
        <Button className="mr-1" onClick={() => switchDisplayInputSource({ source: "0x0f" })}>
          Computer (DP)
        </Button>
        <Button onClick={() => switchDisplayInputSource({ source: "0x11" })}>Xbox One X (HDMI 1)</Button>
      </fieldset>
    </div>
  );
}
