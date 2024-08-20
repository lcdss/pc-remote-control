import { ReactEventHandler } from "react";

export interface ButtonProps {
  type?: HTMLButtonElement["type"];
  disabled?: boolean;
  children: string;
  onClick?: ReactEventHandler<HTMLButtonElement>;
}

export function Button({
  children,
  disabled = false,
  onClick,
  type = "button",
}: ButtonProps) {
  return (
    <button
      className="disabled:cursor-not-allowed font-semibold disabled:text-light-900 disabled:border-rose-500 disabled:bg-dark-400 border-rose-700 border-2 border-solid rounded-sm py-10 text-md text-light-500 cursor-pointer bg-dark-700 hover:bg-rose-700 hover:text-light-50 transition-colors"
      disabled={disabled}
      onClick={onClick}
      type={type}
    >
      {children}
    </button>
  );
}
