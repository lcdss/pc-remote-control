import clsx from "clsx";
import type { ReactEventHandler } from "react";

export interface ButtonProps {
  className?: string;
  type?: HTMLButtonElement["type"];
  disabled?: boolean;
  children: string;
  onClick?: ReactEventHandler<HTMLButtonElement>;
}

export function Button({ className, children, disabled = false, onClick, type = "button" }: ButtonProps) {
  return (
    <button
      className={clsx(
        "cursor-pointer rounded-sm border-2 border-rose-700 border-solid bg-dark-700 py-4 font-semibold text-light-500 text-md transition-colors hover:bg-rose-700 hover:text-light-50 disabled:cursor-not-allowed disabled:border-rose-500 disabled:bg-dark-400 disabled:text-light-900",
        className,
      )}
      disabled={disabled}
      onClick={onClick}
      type={type}
    >
      {children}
    </button>
  );
}
