import { useRef, type MouseEvent, type ReactNode } from "react";

import { openViewer } from "@/components/viewer/viewer";
import { bridge } from "@/utils/bridge/bridge";
import { cn } from "@/utils/cn/cn";
import { useDiagrams } from "@/utils/diagrams/diagrams";
import { leadsElsewhere, sanitize } from "@/utils/sanitize/sanitize";

import "@/components/suggestion/suggestion.css";

export function openClicked(e: MouseEvent) {
  if (!(e.target instanceof Element)) return;
  const picture = e.target.closest("img");
  if (picture && !leadsElsewhere(picture)) {
    e.preventDefault();
    openViewer({ src: picture.src, alt: picture.alt });
    return;
  }
  const link = e.target.closest<HTMLAnchorElement>("a[href]");
  if (link) {
    e.preventDefault();
    void bridge.openUrl(link.href);
  }
}

export function CommentHtml({
  html,
  base,
  className,
  empty,
}: {
  html: string;
  base?: string[] | undefined;
  className?: string | undefined;
  empty?: ReactNode;
}) {
  const clean = sanitize(html, base);
  const ref = useRef<HTMLDivElement>(null);
  useDiagrams(ref, clean);
  if (empty && !clean.trim()) return empty;
  return (
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- only catches clicks bubbling from the links inside, which the keyboard reaches and activates itself.
    <div
      ref={ref}
      className={cn(
        "selectable text-body leading-(--type-reading-leading) break-words [&_a]:text-link [&_a]:underline [&_a]:decoration-link/40 [&_a]:underline-offset-2 [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:font-mono [&_code]:text-callout [&_img]:max-w-full [&_img]:cursor-zoom-in [&_img]:rounded-md [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-2 [&_ul]:list-disc [&_ul]:pl-5 [&_video]:my-2 [&_video]:max-h-[60vh] [&_video]:max-w-full [&_video]:rounded-lg",
        className,
      )}
      onClick={openClicked}
      dangerouslySetInnerHTML={{ __html: clean }}
    />
  );
}
