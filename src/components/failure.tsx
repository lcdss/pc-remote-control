import { useFailure } from "../failures";

export function Failure() {
  const message = useFailure();

  return (
    <div role="alert" className="pointer-events-none fixed inset-x-2 bottom-2">
      {message && (
        <div className="bg-dark-700 rounded-sm border-2 border-solid border-rose-700 p-3 text-rose-200">{message}</div>
      )}
    </div>
  );
}
