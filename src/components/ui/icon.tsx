import { ICONS, type IconName } from "../../icons";

export function Icon(props: { name: IconName }) {
  return (
    <svg class="od-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d={ICONS[props.name]} />
    </svg>
  );
}
