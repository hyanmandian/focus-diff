import { useEffect, useRef, useState, type ReactNode } from "react";

import { Unfolded, UnfoldedContext } from "@/hooks/use-unfolded/use-unfolded";
import { watchRow } from "@/utils/in-view/in-view";

const FEW = 30;
const FIRST = 12;

type Item<T> = { key: string; value: T; estimate: number };

function Row({
  id,
  estimate,
  few,
  first,
  children,
}: {
  id: string;
  estimate: number;
  few: boolean;
  first: boolean;
  children: () => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(few || first);
  const [height, setHeight] = useState(estimate);
  useEffect(() => {
    const row = ref.current!;
    if (few) return;
    return watchRow(row, (isNear) => {
      if (!isNear && (row.contains(document.activeElement) || row.querySelector("textarea"))) return;
      if (!isNear && row.offsetHeight === 0) return;
      if (!isNear) setHeight(row.offsetHeight);
      setNear(isNear);
    });
  }, [few]);
  const shown = few || near;
  return (
    <div ref={ref} data-row={id} style={shown ? undefined : { height }}>
      {shown ? children() : null}
    </div>
  );
}

export function Windowed<T>({ items, children }: { items: Array<Item<T>>; children: (value: T) => ReactNode }) {
  const [unfolded] = useState(() => new Unfolded());
  return (
    <UnfoldedContext value={unfolded}>
      {items.map(({ key, value, estimate }, index) => (
        <Row key={key} id={key} estimate={estimate} few={items.length <= FEW} first={index < FIRST}>
          {() => children(value)}
        </Row>
      ))}
    </UnfoldedContext>
  );
}
