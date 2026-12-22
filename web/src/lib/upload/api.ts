import { gql } from "@/lib/api/graphql";
import { AbortUploadMutation, BeginUploadMutation, CompleteUploadMutation, SignPartsMutation } from "@/lib/api/queries";
import type { UploadApi } from "./engine";

/** The engine's API calls, over GraphQL. */
export const graphqlUploadApi: UploadApi = {
  begin: (input) => gql(BeginUploadMutation, { input }).then((d) => d.beginUpload),
  signParts: (itemId, partNumbers) => gql(SignPartsMutation, { itemId, partNumbers }).then((d) => d.signParts),
  complete: (itemId, parts) => gql(CompleteUploadMutation, { itemId, parts }).then((d) => d.completeUpload),
  abort: (itemId) => gql(AbortUploadMutation, { itemId }).then((d) => d.abortUpload),
};
