import { graphql } from "@/utils/bridge/bridge";
import type { Actor } from "@/utils/engine/engine";

export type Blamed = {
  oid: string;
  headline: string;
  at: string;
  url: string;
  author: Actor;
  pull: { number: number; url: string } | null;
};

type Range = {
  startingLine: number;
  endingLine: number;
  commit: {
    oid: string;
    messageHeadline: string;
    committedDate: string;
    url: string;
    author: { name: string | null; avatarUrl: string; user: { login: string } | null } | null;
  };
};
type Raw = { repository: { object: { blame?: { ranges: Range[] } } | null } };

const FILES = 12;
const known = new Map<string, Promise<Range[]>>();

function ranges(repo: string, sha: string, path: string) {
  const key = `${repo}\n${sha}\n${path}`;
  const kept = known.get(key);
  if (kept) return kept;
  const [owner, name] = repo.split("/");
  const asked = graphql<Raw>(
    `
      query ($owner: String!, $name: String!, $sha: GitObjectID!, $path: String!) {
        repository(owner: $owner, name: $name) {
          object(oid: $sha) {
            ... on Commit {
              blame(path: $path) {
                ranges {
                  startingLine
                  endingLine
                  commit {
                    oid
                    messageHeadline
                    committedDate
                    url
                    author {
                      name
                      avatarUrl(size: 64)
                      user {
                        login
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    `,
    { owner, name, sha, path },
  ).then((data) => data.repository.object?.blame?.ranges ?? []);
  known.set(key, asked);
  asked.catch(() => known.delete(key));
  if (known.size > FILES) known.delete(known.keys().next().value!);
  return asked;
}

export async function blameLine(repo: string, sha: string, path: string, line: number): Promise<Blamed | null> {
  const range = (await ranges(repo, sha, path)).find((r) => r.startingLine <= line && line <= r.endingLine);
  if (!range) return null;
  const { commit } = range;
  const number = /\(#(\d+)\)$/u.exec(commit.messageHeadline)?.[1];
  return {
    oid: commit.oid,
    headline: commit.messageHeadline,
    at: commit.committedDate,
    url: commit.url,
    author: commit.author && {
      login: commit.author.user?.login ?? commit.author.name ?? "",
      name: commit.author.name,
      avatarUrl: commit.author.avatarUrl,
    },
    pull: number ? { number: Number(number), url: `https://github.com/${repo}/pull/${number}` } : null,
  };
}
