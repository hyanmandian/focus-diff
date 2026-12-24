import { useEffect, useState, type RefObject } from "react";

import { watchRow } from "@/utils/in-view/in-view";

// Once near the screen, it stays so: a row that was drawn isn't worth undrawing.
export function useNear(ref: RefObject<Element | null>, already: boolean): boolean {
  const [near, setNear] = useState(already);
  useEffect(() => {
    if (near) return;
    return watchRow(ref.current!, (isNear) => {
      if (isNear) setNear(true);
    });
  }, [near, ref]);
  return near;
}
