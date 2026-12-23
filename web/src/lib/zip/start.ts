import { gql } from "@/lib/api/graphql";
import type { publicApi } from "@/lib/api/public";
import { ZipManifestQuery } from "@/lib/api/queries";
import { zipJobs } from "./jobs";
import type { ZipManifestPage } from "./manifest";

/** Zips a folder the signed-in user can see (R21). Call it straight from a click. */
export const zipFolder = (folder: { id: string; name: string }) =>
  zipJobs.start(folder.name, (after) => gql(ZipManifestQuery, { folderId: folder.id, after }).then((d) => d.zipManifest as ZipManifestPage));

/** Zips a folder through a public link: the linked folder or one inside it (R34). */
export const zipPublicFolder = (api: ReturnType<typeof publicApi>, folder: { id: string; name: string }, rootId: string) =>
  zipJobs.start(folder.name, (after) => api.zipManifest(folder.id === rootId ? undefined : folder.id, after));
