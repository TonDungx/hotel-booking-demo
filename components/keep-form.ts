import { startTransition, type FormEvent } from "react";

/**
 * React resets a form after its action runs, even when the action reports an error. That clears what
 * the person typed, and resets a controlled <select> in the page while its state stays the same, so
 * the next submit sends a value nobody chose. Submitting from onSubmit skips that reset.
 * Keep action={...} on the form as well: it is what works before the script loads.
 */
export const keepForm = (action: (form: FormData) => void) => (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const form = new FormData(e.currentTarget);
  startTransition(() => action(form));
};
