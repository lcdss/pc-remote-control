import { useState } from "react";
import { Button, type ButtonProps } from "./button";

export interface ConfirmButtonProps extends Omit<ButtonProps, "onClick"> {
  /** Shown while waiting for the second press. */
  question: string;
  onConfirm: () => void;
}

export function ConfirmButton({ question, onConfirm, children, ...props }: ConfirmButtonProps) {
  const [asking, setAsking] = useState(false);

  if (!asking) {
    return (
      <Button {...props} onClick={() => setAsking(true)}>
        {children}
      </Button>
    );
  }

  const confirm = () => {
    setAsking(false);
    onConfirm();
  };

  return (
    <div className="flex flex-col gap-1">
      <span>{question}</span>
      <div className="grid grid-cols-2 gap-1">
        <Button onClick={confirm}>{children}</Button>
        <Button onClick={() => setAsking(false)}>Cancel</Button>
      </div>
    </div>
  );
}
