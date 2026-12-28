import type { Element } from "solid-js";

interface ChoiceProps {
  name: string;
  checked: boolean;
  onChoose: () => void;
  children: Element;
}

/** One option of a radio group. Only the state behind it marks it, because the PC can refuse. */
export function Choice(props: ChoiceProps) {
  const onClick = (event: MouseEvent) => {
    event.preventDefault();
    // The browser restores the previous option after this event, over any change made during it
    setTimeout(() => props.onChoose());
  };

  return (
    <label class="choice">
      <input type="radio" name={props.name} checked={props.checked} onClick={onClick} />
      <span>{props.children}</span>
    </label>
  );
}
