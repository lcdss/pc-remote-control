import { ReactEventHandler } from "react";

interface ButtonProps {
  type?: HTMLButtonElement["type"];
  children: string;
  onClick?: ReactEventHandler<HTMLButtonElement>;
}

export default function Button({
  children,
  onClick,
  type = "button",
}: ButtonProps) {
  return (
    <button
      className="border-none py-10 text-md font-medium text-light-500 cursor-pointer bg-indigo-700 hover:bg-indigo-800 hover:text-light-50 transition-colors"
      onClick={onClick}
      type={type}
    >
      {children}
    </button>
  );
}
