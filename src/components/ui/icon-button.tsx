import { ReactEventHandler } from "react";

export interface IconButtonProps {
  type?: HTMLButtonElement["type"];
  disabled?: boolean;
  icon: string;
  onClick?: ReactEventHandler<HTMLButtonElement>;
}

export function IconButton({
  icon,
  disabled = false,
  onClick,
  type = "button",
}: IconButtonProps) {
  return (
    <button
      className="disabled:cursor-not-allowed p-1 text-white cursor-pointer bg-dark-700 hover:bg-rose-700 transition-colors border-none rounded-full text-5xl"
      disabled={disabled}
      onClick={onClick}
      type={type}
    >
      <div className={icon}></div>
    </button>
  );
}
