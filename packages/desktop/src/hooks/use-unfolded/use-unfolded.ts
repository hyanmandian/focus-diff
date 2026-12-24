import { createContext, useContext, useState } from "react";

/** What's been folded or unfolded in a list whose rows leave the page while they're far away. */
export class Unfolded {
  private readonly rows = new Map<string, boolean>();

  get(key: string) {
    return this.rows.get(key);
  }

  set(key: string, open: boolean) {
    this.rows.set(key, open);
  }
}

export const UnfoldedContext = createContext<Unfolded | null>(null);

export function useUnfolded(key: string, initial: boolean) {
  const kept = useContext(UnfoldedContext);
  const [open, setOpen] = useState(() => kept?.get(key) ?? initial);
  const change = (next: boolean) => {
    kept?.set(key, next);
    setOpen(next);
  };
  return [open, change] as const;
}
