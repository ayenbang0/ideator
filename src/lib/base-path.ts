/**
 * Prefix for files served from `public/` and for internal links. Empty for the
 * app (it runs at the root on the user's machine); `/ideator` for the static
 * site build (`npm run build:site`), which sets NEXT_PUBLIC_BASE_PATH.
 * @precondition `path` starts with "/".
 */
export function withBase(path: `/${string}`): string {
  return `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}${path}`;
}
