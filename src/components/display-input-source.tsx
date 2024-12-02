import type { FormEvent } from "react";
import { switchDisplayInputSource } from "../api";
import { Button } from "./ui";

export function DisplayInputSource() {
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const item = event.currentTarget.elements.namedItem("source") as HTMLSelectElement;
    switchDisplayInputSource({ source: item.value });
  };

  return (
    <div className="p-2">
      <form onSubmit={handleSubmit}>
        <fieldset className="inline-block border-none">
          <label htmlFor="source">Input Source: </label>
          <select className="p-2" id="source" name="source">
            <option value="0x0f">Computer (DP)</option>
            <option value="0x11">Xbox One X (HDMI 1)</option>
          </select>
        </fieldset>

        <Button type="submit">Change</Button>
      </form>
    </div>
  );
}
