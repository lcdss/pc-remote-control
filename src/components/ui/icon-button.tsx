import { clsx } from "clsx";
import type { ReactEventHandler } from "react";

export interface IconButtonProps {
  className?: string;
  size?: string;
  type?: HTMLButtonElement["type"];
  disabled?: boolean;
  icon: string;
  title?: string;
  onClick?: ReactEventHandler<HTMLButtonElement>;
}

export function IconButton({
  className,
  title,
  size,
  icon,
  disabled = false,
  onClick,
  type = "button",
}: IconButtonProps) {
  return (
    <button
      className={clsx(
        "flex-inline cursor-pointer items-center justify-center rounded-full border-none bg-transparent p-1 text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed",
        className,
      )}
      title={title}
      disabled={disabled}
      onClick={onClick}
      type={type}
    >
      <span className={clsx(icon, size)} />
    </button>
  );
}
