import { lazy, Suspense, useMemo, type ReactNode } from "react";
import "@git-diff-view/react/styles/diff-view-pure.css";

const LazyDiffView = lazy(() => import("@git-diff-view/react").then((module) => ({ default: module.DiffView })));

function patchHunks(patch: string): string[] {
  const first = patch.search(/^@@ /mu);
  if (first < 0) return [];
  return patch
    .slice(first)
    .split(/(?=^@@ )/mu)
    .filter(Boolean);
}

export function PatchView({ patch, path, fallback }: { patch: string; path: string; fallback: ReactNode }) {
  const hunks = useMemo(() => patchHunks(patch), [patch]);
  return hunks.length ? (
    <Suspense fallback={fallback}>
      <LazyDiffView
        data={{ oldFile: { fileName: path }, newFile: { fileName: path }, hunks }}
        diffViewMode={4}
        diffViewTheme={document.documentElement.dataset.theme === "dark" ? "dark" : "light"}
        diffViewWrap
        diffViewHighlight={false}
      />
    </Suspense>
  ) : null;
}
