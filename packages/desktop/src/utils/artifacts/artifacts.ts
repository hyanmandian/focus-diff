import { useEffect, useState } from "react";

import { github } from "@/utils/bridge/bridge";
import type { Details } from "@/utils/details/details";

type Raw = {
  number: number;
  type: string;
  name: string;
  body: string | null;
  commit_oid: string | null;
  creator: { login: string; id: number } | null;
  updated_at: string;
};

export type Artifact = {
  number: number;
  kind: "page" | "text";
  name: string;
  body: string;
  outdated: boolean;
  by: { login: string; avatarUrl: string } | null;
  at: string;
  url: string;
};

type Place = Pick<Details, "owner" | "repo" | "number" | "url" | "headRefOid">;

export async function loadArtifacts(d: Place): Promise<Artifact[]> {
  const raw = await github(
    "GET",
    `/repos/${d.owner}/${d.repo}/pulls/${d.number}/artifacts?commit_oid=all&per_page=100`,
  );
  if (!Array.isArray(raw)) return [];
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the shape GitHub's artifacts API answers in
  return (raw as Raw[]).map((a) => ({
    number: a.number,
    kind: a.type === "embedded_html" ? "page" : "text",
    name: a.name,
    body: a.body ?? "",
    outdated: a.commit_oid !== null && a.commit_oid !== d.headRefOid,
    by: a.creator && {
      login: a.creator.login,
      avatarUrl: `https://avatars.githubusercontent.com/u/${a.creator.id}?s=64`,
    },
    at: a.updated_at,
    url: `${d.url}/artifacts/${a.number}`,
  }));
}

export function useArtifacts({ owner, repo, number, url, headRefOid, updatedAt }: Details): Artifact[] {
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  useEffect(() => {
    if (!updatedAt) return;
    let live = true;
    const look = async () => {
      try {
        const found = await loadArtifacts({ owner, repo, number, url, headRefOid });
        if (live) setArtifacts(found);
      } catch {}
    };
    void look();
    return () => {
      live = false;
    };
  }, [owner, repo, number, url, headRefOid, updatedAt]);
  return artifacts;
}

const UNWANTED = "script, base, iframe, frame, object, embed, form, meta[http-equiv]";

export function safePage(html: string): string {
  const page = new DOMParser().parseFromString(html, "text/html");
  for (const element of page.querySelectorAll(UNWANTED)) element.remove();
  for (const element of page.querySelectorAll("*"))
    for (const name of element.getAttributeNames()) if (name.startsWith("on")) element.removeAttribute(name);
  for (const link of page.querySelectorAll("a, area")) {
    const to = link.getAttribute("href") ?? link.getAttribute("xlink:href") ?? "";
    if (to.startsWith("#")) continue;
    link.removeAttribute("xlink:href");
    if (to.startsWith("https://")) link.setAttribute("target", "_top");
    else link.removeAttribute("href");
  }
  return `<!doctype html>${page.documentElement.outerHTML}`;
}

export const excerpt = (markdown: string) =>
  markdown
    .replaceAll(/<!--[\s\S]*?-->/gu, "")
    .split("\n")
    .filter((line) => !/^\s*(?:\||```)/u.test(line))
    .map((line) =>
      line
        .replaceAll(/^\s*[-+]\s|-{3,}|<[^>]*>|[#*_`>|]/gu, " ")
        .replaceAll(/\[([^\]]*)\]\([^)]*\)/gu, "$1")
        .replaceAll(/\s+/gu, " ")
        .trim(),
    )
    .filter(Boolean)
    .join("\n")
    .slice(0, 220);
