import { getSingularPatch, type FileDiffMetadata } from "@pierre/diffs";

import { patchHash } from "@/utils/hashes/hashes";
import type { ReviewFile } from "@/utils/review/review";
import { inSlices } from "@/utils/slices/slices";
import { ignoreWhitespace } from "@/utils/whitespace/whitespace";

const parsed = new WeakMap<ReviewFile, FileDiffMetadata>();

export function parsePatch(file: ReviewFile, whitespace = false): FileDiffMetadata {
  if (whitespace) return getSingularPatch(ignoreWhitespace(file.patch));
  let diff = parsed.get(file);
  if (!diff) {
    diff = getSingularPatch(file.patch);
    parsed.set(file, diff);
  }
  return diff;
}

export const parseAhead = (files: ReviewFile[]) =>
  inSlices(files, (file) => {
    if (!file.patch) return;
    patchHash(file);
    try {
      parsePatch(file);
    } catch {}
  });
