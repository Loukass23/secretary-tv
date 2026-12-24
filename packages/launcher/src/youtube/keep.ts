// The library of the profile that is watching, and the new videos of its channels (library.ts, uploads.ts in the youtube
// package), one of each for the page.
import { currentOwner, kvNow, storeFor } from "@secretary/catalog-kit/src/lib/owner.ts";
import { createUploads, type Uploads } from "@secretary/youtube";
import { createLibrary, type Library } from "./library.ts";

let kept: { owner: string | null; lib: Library; uploads: Uploads } | null = null;
export function youtubeNow(): { owner: string | null; lib: Library; uploads: Uploads } {
  const owner = currentOwner();
  if (!kept || kept.owner !== owner) kept = { owner, lib: createLibrary(storeFor(() => owner)), uploads: createUploads({ kv: kvNow() }) };
  return kept;
}
