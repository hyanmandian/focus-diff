import { CommentHtml } from "@/components/comment-html/comment-html";
import { cn } from "@/utils/cn/cn";
import { useT } from "@/utils/i18n/i18n";

export function Prose({ html, className }: { html: string; className?: string | undefined }) {
  const t = useT();
  return (
    <CommentHtml
      html={html}
      empty={<p className="text-body text-muted-foreground italic">{t("review.noDescription")}</p>}
      className={cn(
        "prose-sm [&_h1]:text-title3 [&_h1]:font-semibold [&_h2]:text-headline [&_h2]:font-bold [&_h3]:font-semibold [&_li]:my-0.5 [&_p]:my-2 [&_pre]:rounded-lg [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_video]:max-h-[70vh] [&_video]:bg-black [&>:first-child]:mt-0 [&>:last-child]:mb-0",
        "[&_table]:block [&_table]:overflow-x-auto [&_td]:border [&_td]:px-2 [&_th]:border [&_th]:px-2",
        className,
      )}
    />
  );
}
