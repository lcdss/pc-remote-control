import clsx from "clsx";
import type { ReactEventHandler } from "react";

export interface ButtonProps {
  className?: string;
  type?: HTMLButtonElement["type"];
  disabled?: boolean;
  /** Marks the current choice in a group. */
  active?: boolean;
  children: string;
  onClick?: ReactEventHandler<HTMLButtonElement>;
}

export function Button({ className, children, disabled = false, active, onClick, type = "button" }: ButtonProps) {
  return (
    <button
      className={clsx(
        "text-light-500 text-md hover:text-light-50 disabled:bg-dark-400 disabled:text-light-900 cursor-pointer rounded-sm border-2 border-solid border-rose-700 py-4 font-semibold transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:border-rose-500",
        active ? "bg-rose-700" : "bg-dark-700",
        className,
      )}
      disabled={disabled}
      aria-pressed={active}
      onClick={onClick}
      type={type}
    >
      {children}
    </button>
  );
}
