import { unstable_rethrow } from "next/navigation";
import { startTransition, useActionState, useState, useTransition, type FormEvent } from "react";

/**
 * React resets a form after its action runs, even when the action reports an error. That clears what
 * the person typed, and resets a controlled <select> in the page while its state stays the same, so
 * the next submit sends a value nobody chose. Submitting from onSubmit skips that reset, and lets a
 * lost connection show `lost` in the form instead of replacing the whole page with the error page.
 * Keep action={...} on the form as well: it is what works before the script loads.
 */
export function useKeptForm<S extends object>(serverAction: (state: S, form: FormData) => Promise<S>, lost: S) {
  const [first, action] = useActionState(serverAction as (state: Awaited<S>, form: FormData) => Promise<S>, {} as Awaited<S>);
  const [latest, setLatest] = useState<S>();
  const [pending, start] = useTransition();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    start(async () => {
      let next: S;
      try {
        next = await serverAction({} as S, form);
      } catch (error) {
        unstable_rethrow(error); // a redirect also arrives as an error
        next = { ...lost };
      }
      startTransition(() => setLatest(next));
    });
  };
  return { state: latest ?? (first as S), action, submit, pending };
}
