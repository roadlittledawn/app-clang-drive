/* eslint-disable */
/** Internal type. DO NOT USE DIRECTLY. */
type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
/** Internal type. DO NOT USE DIRECTLY. */
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
import type { DocumentTypeDecoration } from '@graphql-typed-document-node/core';
export type AiStatus =
  /** Described (and read, for images and scans) by AI. */
  | 'DONE'
  /** AI couldn't describe it. */
  | 'FAILED'
  /** This month's AI limit was reached. */
  | 'LIMIT'
  /** Nothing to send to AI (no text, or a type that isn't processed). */
  | 'NONE'
  /** The AI step is switched off. */
  | 'OFF'
  /** "Don't read contents" is on (R56): no text was read and nothing went to AI. */
  | 'PRIVATE';

export type BeginUploadInput = {
  driveId: string | number;
  /** The browser's MIME type; anything invalid becomes application/octet-stream. */
  mimeType?: string | null | undefined;
  name: string;
  parentId?: string | number | null | undefined;
  /** Folder upload: the folders between parentId and the file, such as Trip/Day 1 (without the file's name). */
  relativePath?: string | null | undefined;
  /** Bytes, up to 5 GB. */
  size: number;
  /**
   * Turns "Don't read contents" on for this file from the start (R56), so nothing is read from it or
   * sent to AI, not even once. Leave it out to follow the folder it goes into.
   */
  skipContents?: boolean | null | undefined;
};

export type DriveKind =
  | 'PERSONAL'
  | 'SHARED';

export type DriveRole =
  | 'EDITOR'
  | 'MANAGER'
  | 'VIEWER';

export type ItemKind =
  | 'FILE'
  | 'FOLDER';

/** Null or an empty list clears a field. */
export type MetadataInput = {
  /** When it's from: YYYY, YYYY-MM or YYYY-MM-DD. */
  date?: string | null | undefined;
  description?: string | null | undefined;
  people?: Array<string> | null | undefined;
  place?: string | null | undefined;
  tags?: Array<string> | null | undefined;
};

/** Who set a piece of metadata: a person, or the AI processor (which never overwrites a person). */
export type MetadataSource =
  | 'AI'
  | 'USER';

export type PartInput = {
  etag: string;
  partNumber: number;
};

/** Exactly one of userId (someone from the users list) or email. */
export type PrincipalInput = {
  email?: string | null | undefined;
  userId?: string | number | null | undefined;
};

export type ProcessingStatus =
  | 'DONE'
  /** Couldn't be processed; error says why. retryProcessing tries again. */
  | 'FAILED'
  /** Waiting in the queue. */
  | 'PENDING'
  /** Being read now. */
  | 'PROCESSING'
  /** Not a type that's processed; error says why. */
  | 'SKIPPED';

export type Role =
  | 'EDITOR'
  | 'MANAGER'
  | 'NONE'
  | 'OWNER'
  | 'VIEWER';

export type ShareRole =
  | 'EDITOR'
  | 'VIEWER';

export type SortDirection =
  | 'ASC'
  | 'DESC';

export type SortField =
  | 'MODIFIED'
  | 'NAME'
  | 'SIZE'
  | 'TYPE';

export type SortInput = {
  direction?: SortDirection;
  field?: SortField;
};

export type UploadMethod =
  /** Split the file into partCount parts of partSize bytes (the last may be smaller) and PUT each to its signParts URL. */
  | 'MULTIPART'
  /** PUT the whole file to url, with the Content-Type header set to contentType. */
  | 'SINGLE';

export type DrivesQueryVariables = Exact<{ [key: string]: never; }>;


export type DrivesQuery = { drives: Array<{ id: string, kind: DriveKind, name: string, myRole: Role, members: Array<{ person: { id: string, name: string | null, email: string } }> }> };

export type MeQueryVariables = Exact<{ [key: string]: never; }>;


export type MeQuery = { me: { id: string, email: string, name: string | null, isAdmin: boolean } };

export type FolderQueryVariables = Exact<{
  driveId: string | number;
  id?: string | number | null | undefined;
  sort?: SortInput | null | undefined;
  after?: string | null | undefined;
}>;


export type FolderQuery = { folder: { myRole: Role, nextCursor: string | null, drive: { id: string, name: string, kind: DriveKind, myRole: Role }, folder: { id: string, name: string, contentsPrivate: boolean, path: Array<{ id: string, name: string }> } | null, items: Array<{ id: string, kind: ItemKind, name: string, size: number | null, category: string | null, ext: string | null, modifiedAt: string, uploaderName: string, skipContents: boolean, thumbnailUrl: string | null }> } };

export type CreateFolderPathMutationVariables = Exact<{
  driveId: string | number;
  parentId?: string | number | null | undefined;
  path: string;
}>;


export type CreateFolderPathMutation = { createFolderPath: { id: string } };

export type CreateFolderMutationVariables = Exact<{
  driveId: string | number;
  parentId?: string | number | null | undefined;
  name: string;
}>;


export type CreateFolderMutation = { createFolder: { id: string, name: string } };

export type DriveDetailsQueryVariables = Exact<{
  id: string | number;
}>;


export type DriveDetailsQuery = { drive: { id: string, kind: DriveKind, name: string, myRole: Role, members: Array<{ role: DriveRole, addedAt: string, person: { id: string, name: string | null, email: string } }>, pendingMembers: Array<{ email: string, role: DriveRole, addedAt: string }> } | null };

export type DriveDetailsFragment = { id: string, kind: DriveKind, name: string, myRole: Role, members: Array<{ role: DriveRole, addedAt: string, person: { id: string, name: string | null, email: string } }>, pendingMembers: Array<{ email: string, role: DriveRole, addedAt: string }> };

export type UsersQueryVariables = Exact<{
  q?: string | null | undefined;
}>;


export type UsersQuery = { users: Array<{ id: string, name: string | null, email: string }> };

export type CreateSharedDriveMutationVariables = Exact<{
  name: string;
}>;


export type CreateSharedDriveMutation = { createSharedDrive: { id: string, kind: DriveKind, name: string, myRole: Role, members: Array<{ role: DriveRole, addedAt: string, person: { id: string, name: string | null, email: string } }>, pendingMembers: Array<{ email: string, role: DriveRole, addedAt: string }> } };

export type RenameDriveMutationVariables = Exact<{
  id: string | number;
  name: string;
}>;


export type RenameDriveMutation = { renameDrive: { id: string, kind: DriveKind, name: string, myRole: Role, members: Array<{ role: DriveRole, addedAt: string, person: { id: string, name: string | null, email: string } }>, pendingMembers: Array<{ email: string, role: DriveRole, addedAt: string }> } };

export type SetMemberMutationVariables = Exact<{
  driveId: string | number;
  user: PrincipalInput;
  role?: DriveRole | null | undefined;
}>;


export type SetMemberMutation = { setMember: { id: string, kind: DriveKind, name: string, myRole: Role, members: Array<{ role: DriveRole, addedAt: string, person: { id: string, name: string | null, email: string } }>, pendingMembers: Array<{ email: string, role: DriveRole, addedAt: string }> } };

export type BeginUploadMutationVariables = Exact<{
  input: BeginUploadInput;
}>;


export type BeginUploadMutation = { beginUpload: { method: UploadMethod, url: string | null, contentType: string, partSize: number | null, partCount: number | null, item: { id: string, name: string } } };

export type SignPartsMutationVariables = Exact<{
  itemId: string | number;
  partNumbers: Array<number> | number;
}>;


export type SignPartsMutation = { signParts: Array<{ partNumber: number, url: string }> };

export type CompleteUploadMutationVariables = Exact<{
  itemId: string | number;
  parts?: Array<PartInput> | PartInput | null | undefined;
}>;


export type CompleteUploadMutation = { completeUpload: { id: string, name: string } };

export type AbortUploadMutationVariables = Exact<{
  itemId: string | number;
}>;


export type AbortUploadMutation = { abortUpload: boolean };

export type SearchQueryVariables = Exact<{
  q: string;
  after?: string | null | undefined;
}>;


export type SearchQuery = { search: { text: string, nextCursor: string | null, applied: { ignored: Array<string> }, hits: Array<{ driveName: string, item: { id: string, kind: ItemKind, name: string, driveId: string, parentId: string | null, category: string | null, size: number | null, modifiedAt: string, uploaderName: string, path: Array<{ id: string, name: string }>, drive: { myRole: Role } }, highlights: Array<{ field: string, parts: Array<{ text: string, hit: boolean }> }> }> } };

export type ItemDetailsFragment = { id: string, kind: ItemKind, name: string, hasText: boolean, skipContents: boolean, contentsPrivate: boolean, thumbnailUrl: string | null, driveId: string, parentId: string | null, size: number | null, mimeType: string | null, ext: string | null, category: string | null, uploaderId: string, uploaderName: string, createdAt: string, modifiedAt: string, people: Array<string>, place: string | null, date: string | null, myRole: Role, contents: { files: number, bytes: number } | null, processing: { status: ProcessingStatus, ai: AiStatus | null, error: string | null, canRetry: boolean } | null, contentsPrivateFrom: { id: string, name: string } | null, path: Array<{ id: string, name: string }>, lastEditor: { id: string, name: string | null, email: string }, description: { value: string, source: MetadataSource } | null, tags: Array<{ name: string, source: MetadataSource }>, drive: { id: string, name: string, kind: DriveKind, myRole: Role, members: Array<{ person: { id: string } }> }, shares: Array<{ id: string, email: string | null, pending: boolean, role: ShareRole, sharedAt: string, person: { id: string, name: string | null, email: string } | null, sharedBy: { id: string, name: string | null }, via: { id: string, name: string } | null }>, links: Array<{ id: string, expiresAt: string, createdAt: string, createdBy: { id: string, name: string | null, email: string } }> };

export type LinkEntryFragment = { id: string, expiresAt: string, createdAt: string, createdBy: { id: string, name: string | null, email: string } };

export type CreateLinkMutationVariables = Exact<{
  itemId: string | number;
  expiresAt: string;
}>;


export type CreateLinkMutation = { createLink: { token: string, link: { id: string, expiresAt: string, createdAt: string, createdBy: { id: string, name: string | null, email: string } } } };

export type RevokeLinkMutationVariables = Exact<{
  id: string | number;
}>;


export type RevokeLinkMutation = { revokeLink: Array<{ id: string, expiresAt: string, createdAt: string, createdBy: { id: string, name: string | null, email: string } }> };

export type ShareEntryFragment = { id: string, email: string | null, pending: boolean, role: ShareRole, sharedAt: string, person: { id: string, name: string | null, email: string } | null, sharedBy: { id: string, name: string | null }, via: { id: string, name: string } | null };

export type ShareMutationVariables = Exact<{
  itemId: string | number;
  user: PrincipalInput;
  role?: ShareRole | null | undefined;
}>;


export type ShareMutation = { share: Array<{ id: string, email: string | null, pending: boolean, role: ShareRole, sharedAt: string, person: { id: string, name: string | null, email: string } | null, sharedBy: { id: string, name: string | null }, via: { id: string, name: string } | null }> };

export type SharedWithMeQueryVariables = Exact<{
  after?: string | null | undefined;
}>;


export type SharedWithMeQuery = { sharedWithMe: { nextCursor: string | null, entries: Array<{ role: ShareRole, sharedAt: string, sharedBy: { id: string, name: string | null, email: string }, item: { id: string, kind: ItemKind, name: string, driveId: string, size: number | null, ext: string | null, category: string | null, modifiedAt: string } }> } };

export type ItemQueryVariables = Exact<{
  id: string | number;
}>;


export type ItemQuery = { item: { id: string, kind: ItemKind, name: string, hasText: boolean, skipContents: boolean, contentsPrivate: boolean, thumbnailUrl: string | null, driveId: string, parentId: string | null, size: number | null, mimeType: string | null, ext: string | null, category: string | null, uploaderId: string, uploaderName: string, createdAt: string, modifiedAt: string, people: Array<string>, place: string | null, date: string | null, myRole: Role, contents: { files: number, bytes: number } | null, processing: { status: ProcessingStatus, ai: AiStatus | null, error: string | null, canRetry: boolean } | null, contentsPrivateFrom: { id: string, name: string } | null, path: Array<{ id: string, name: string }>, lastEditor: { id: string, name: string | null, email: string }, description: { value: string, source: MetadataSource } | null, tags: Array<{ name: string, source: MetadataSource }>, drive: { id: string, name: string, kind: DriveKind, myRole: Role, members: Array<{ person: { id: string } }> }, shares: Array<{ id: string, email: string | null, pending: boolean, role: ShareRole, sharedAt: string, person: { id: string, name: string | null, email: string } | null, sharedBy: { id: string, name: string | null }, via: { id: string, name: string } | null }>, links: Array<{ id: string, expiresAt: string, createdAt: string, createdBy: { id: string, name: string | null, email: string } }> } };

export type RenameItemMutationVariables = Exact<{
  id: string | number;
  name: string;
}>;


export type RenameItemMutation = { renameItem: { id: string, kind: ItemKind, name: string, hasText: boolean, skipContents: boolean, contentsPrivate: boolean, thumbnailUrl: string | null, driveId: string, parentId: string | null, size: number | null, mimeType: string | null, ext: string | null, category: string | null, uploaderId: string, uploaderName: string, createdAt: string, modifiedAt: string, people: Array<string>, place: string | null, date: string | null, myRole: Role, contents: { files: number, bytes: number } | null, processing: { status: ProcessingStatus, ai: AiStatus | null, error: string | null, canRetry: boolean } | null, contentsPrivateFrom: { id: string, name: string } | null, path: Array<{ id: string, name: string }>, lastEditor: { id: string, name: string | null, email: string }, description: { value: string, source: MetadataSource } | null, tags: Array<{ name: string, source: MetadataSource }>, drive: { id: string, name: string, kind: DriveKind, myRole: Role, members: Array<{ person: { id: string } }> }, shares: Array<{ id: string, email: string | null, pending: boolean, role: ShareRole, sharedAt: string, person: { id: string, name: string | null, email: string } | null, sharedBy: { id: string, name: string | null }, via: { id: string, name: string } | null }>, links: Array<{ id: string, expiresAt: string, createdAt: string, createdBy: { id: string, name: string | null, email: string } }> } };

export type MoveItemsMutationVariables = Exact<{
  ids: Array<string | number> | string | number;
  driveId: string | number;
  parentId?: string | number | null | undefined;
}>;


export type MoveItemsMutation = { moveItems: Array<{ id: string, kind: ItemKind, name: string, hasText: boolean, skipContents: boolean, contentsPrivate: boolean, thumbnailUrl: string | null, driveId: string, parentId: string | null, size: number | null, mimeType: string | null, ext: string | null, category: string | null, uploaderId: string, uploaderName: string, createdAt: string, modifiedAt: string, people: Array<string>, place: string | null, date: string | null, myRole: Role, contents: { files: number, bytes: number } | null, processing: { status: ProcessingStatus, ai: AiStatus | null, error: string | null, canRetry: boolean } | null, contentsPrivateFrom: { id: string, name: string } | null, path: Array<{ id: string, name: string }>, lastEditor: { id: string, name: string | null, email: string }, description: { value: string, source: MetadataSource } | null, tags: Array<{ name: string, source: MetadataSource }>, drive: { id: string, name: string, kind: DriveKind, myRole: Role, members: Array<{ person: { id: string } }> }, shares: Array<{ id: string, email: string | null, pending: boolean, role: ShareRole, sharedAt: string, person: { id: string, name: string | null, email: string } | null, sharedBy: { id: string, name: string | null }, via: { id: string, name: string } | null }>, links: Array<{ id: string, expiresAt: string, createdAt: string, createdBy: { id: string, name: string | null, email: string } }> }> };

export type UpdateMetadataMutationVariables = Exact<{
  id: string | number;
  input: MetadataInput;
}>;


export type UpdateMetadataMutation = { updateMetadata: { id: string, kind: ItemKind, name: string, hasText: boolean, skipContents: boolean, contentsPrivate: boolean, thumbnailUrl: string | null, driveId: string, parentId: string | null, size: number | null, mimeType: string | null, ext: string | null, category: string | null, uploaderId: string, uploaderName: string, createdAt: string, modifiedAt: string, people: Array<string>, place: string | null, date: string | null, myRole: Role, contents: { files: number, bytes: number } | null, processing: { status: ProcessingStatus, ai: AiStatus | null, error: string | null, canRetry: boolean } | null, contentsPrivateFrom: { id: string, name: string } | null, path: Array<{ id: string, name: string }>, lastEditor: { id: string, name: string | null, email: string }, description: { value: string, source: MetadataSource } | null, tags: Array<{ name: string, source: MetadataSource }>, drive: { id: string, name: string, kind: DriveKind, myRole: Role, members: Array<{ person: { id: string } }> }, shares: Array<{ id: string, email: string | null, pending: boolean, role: ShareRole, sharedAt: string, person: { id: string, name: string | null, email: string } | null, sharedBy: { id: string, name: string | null }, via: { id: string, name: string } | null }>, links: Array<{ id: string, expiresAt: string, createdAt: string, createdBy: { id: string, name: string | null, email: string } }> } };

export type ZipManifestQueryVariables = Exact<{
  folderId: string | number;
  after?: string | null | undefined;
}>;


export type ZipManifestQuery = { zipManifest: { folderName: string, totalFiles: number, totalBytes: number, next: string | null, entries: Array<{ id: string, path: string, size: number, url: string, modifiedAt: string }> } };

export type DownloadUrlQueryVariables = Exact<{
  id: string | number;
  inline?: boolean | null | undefined;
}>;


export type DownloadUrlQuery = { downloadUrl: { url: string, expiresAt: string, inline: boolean, contentType: string } };

export type TrashEntryFragment = { id: string, kind: ItemKind, name: string, driveId: string, size: number | null, category: string | null, trashedAt: string | null, purgesAt: string | null, path: Array<{ id: string, name: string }>, trashedBy: { id: string, name: string | null, email: string } | null };

export type TrashQueryVariables = Exact<{
  driveId: string | number;
  after?: string | null | undefined;
}>;


export type TrashQuery = { trash: { myRole: Role, nextCursor: string | null, drive: { id: string, name: string, kind: DriveKind }, items: Array<{ id: string, kind: ItemKind, name: string, driveId: string, size: number | null, category: string | null, trashedAt: string | null, purgesAt: string | null, path: Array<{ id: string, name: string }>, trashedBy: { id: string, name: string | null, email: string } | null }> } };

export type DeletedDrivesQueryVariables = Exact<{ [key: string]: never; }>;


export type DeletedDrivesQuery = { deletedDrives: Array<{ id: string, name: string, deletedAt: string | null, purgesAt: string | null }> };

export type TrashItemsMutationVariables = Exact<{
  ids: Array<string | number> | string | number;
}>;


export type TrashItemsMutation = { trashItems: number };

export type RestoreItemsMutationVariables = Exact<{
  ids: Array<string | number> | string | number;
}>;


export type RestoreItemsMutation = { restoreItems: number };

export type DeleteForeverMutationVariables = Exact<{
  ids: Array<string | number> | string | number;
}>;


export type DeleteForeverMutation = { deleteForever: number };

export type DeleteDriveMutationVariables = Exact<{
  id: string | number;
}>;


export type DeleteDriveMutation = { deleteDrive: boolean };

export type RestoreDriveMutationVariables = Exact<{
  id: string | number;
}>;


export type RestoreDriveMutation = { restoreDrive: { id: string } };

export type RecentQueryVariables = Exact<{
  byMe?: boolean | null | undefined;
  after?: string | null | undefined;
}>;


export type RecentQuery = { recent: { nextCursor: string | null, items: Array<{ id: string, kind: ItemKind, name: string, driveId: string, size: number | null, ext: string | null, category: string | null, modifiedAt: string, uploaderName: string, path: Array<{ id: string, name: string }>, lastEditor: { id: string, name: string | null, email: string }, drive: { id: string, name: string, kind: DriveKind, myRole: Role } }> } };

export type StorageQueryVariables = Exact<{ [key: string]: never; }>;


export type StorageQuery = { storage: { total: number, allDrives: number | null, database: number | null, drives: Array<{ id: string, name: string, kind: DriveKind, bytesUsed: number }> } };

export type SetSkipContentsMutationVariables = Exact<{
  id: string | number;
  skip: boolean;
}>;


export type SetSkipContentsMutation = { setSkipContents: { id: string, kind: ItemKind, name: string, hasText: boolean, skipContents: boolean, contentsPrivate: boolean, thumbnailUrl: string | null, driveId: string, parentId: string | null, size: number | null, mimeType: string | null, ext: string | null, category: string | null, uploaderId: string, uploaderName: string, createdAt: string, modifiedAt: string, people: Array<string>, place: string | null, date: string | null, myRole: Role, contents: { files: number, bytes: number } | null, processing: { status: ProcessingStatus, ai: AiStatus | null, error: string | null, canRetry: boolean } | null, contentsPrivateFrom: { id: string, name: string } | null, path: Array<{ id: string, name: string }>, lastEditor: { id: string, name: string | null, email: string }, description: { value: string, source: MetadataSource } | null, tags: Array<{ name: string, source: MetadataSource }>, drive: { id: string, name: string, kind: DriveKind, myRole: Role, members: Array<{ person: { id: string } }> }, shares: Array<{ id: string, email: string | null, pending: boolean, role: ShareRole, sharedAt: string, person: { id: string, name: string | null, email: string } | null, sharedBy: { id: string, name: string | null }, via: { id: string, name: string } | null }>, links: Array<{ id: string, expiresAt: string, createdAt: string, createdBy: { id: string, name: string | null, email: string } }> } };

export type RetryProcessingMutationVariables = Exact<{
  id: string | number;
}>;


export type RetryProcessingMutation = { retryProcessing: { id: string, kind: ItemKind, name: string, hasText: boolean, skipContents: boolean, contentsPrivate: boolean, thumbnailUrl: string | null, driveId: string, parentId: string | null, size: number | null, mimeType: string | null, ext: string | null, category: string | null, uploaderId: string, uploaderName: string, createdAt: string, modifiedAt: string, people: Array<string>, place: string | null, date: string | null, myRole: Role, contents: { files: number, bytes: number } | null, processing: { status: ProcessingStatus, ai: AiStatus | null, error: string | null, canRetry: boolean } | null, contentsPrivateFrom: { id: string, name: string } | null, path: Array<{ id: string, name: string }>, lastEditor: { id: string, name: string | null, email: string }, description: { value: string, source: MetadataSource } | null, tags: Array<{ name: string, source: MetadataSource }>, drive: { id: string, name: string, kind: DriveKind, myRole: Role, members: Array<{ person: { id: string } }> }, shares: Array<{ id: string, email: string | null, pending: boolean, role: ShareRole, sharedAt: string, person: { id: string, name: string | null, email: string } | null, sharedBy: { id: string, name: string | null }, via: { id: string, name: string } | null }>, links: Array<{ id: string, expiresAt: string, createdAt: string, createdBy: { id: string, name: string | null, email: string } }> } };

export class TypedDocumentString<TResult, TVariables>
  extends String
  implements DocumentTypeDecoration<TResult, TVariables>
{
  __apiType?: NonNullable<DocumentTypeDecoration<TResult, TVariables>['__apiType']>;
  private value: string;
  public __meta__?: Record<string, any> | undefined;

  constructor(value: string, __meta__?: Record<string, any> | undefined) {
    super(value);
    this.value = value;
    this.__meta__ = __meta__;
  }

  override toString(): string & DocumentTypeDecoration<TResult, TVariables> {
    return this.value;
  }
}
export const DriveDetailsFragmentDoc = new TypedDocumentString(`
    fragment DriveDetails on Drive {
  id
  kind
  name
  myRole
  members {
    person {
      id
      name
      email
    }
    role
    addedAt
  }
  pendingMembers {
    email
    role
    addedAt
  }
}
    `, {"fragmentName":"DriveDetails"}) as unknown as TypedDocumentString<DriveDetailsFragment, unknown>;
export const ShareEntryFragmentDoc = new TypedDocumentString(`
    fragment ShareEntry on Share {
  id
  person {
    id
    name
    email
  }
  email
  pending
  role
  sharedBy {
    id
    name
  }
  sharedAt
  via {
    id
    name
  }
}
    `, {"fragmentName":"ShareEntry"}) as unknown as TypedDocumentString<ShareEntryFragment, unknown>;
export const LinkEntryFragmentDoc = new TypedDocumentString(`
    fragment LinkEntry on Link {
  id
  expiresAt
  createdAt
  createdBy {
    id
    name
    email
  }
}
    `, {"fragmentName":"LinkEntry"}) as unknown as TypedDocumentString<LinkEntryFragment, unknown>;
export const ItemDetailsFragmentDoc = new TypedDocumentString(`
    fragment ItemDetails on Item {
  id
  kind
  name
  contents {
    files
    bytes
  }
  processing {
    status
    ai
    error
    canRetry
  }
  hasText
  skipContents
  contentsPrivate
  contentsPrivateFrom {
    id
    name
  }
  thumbnailUrl(size: LARGE)
  driveId
  parentId
  path {
    id
    name
  }
  size
  mimeType
  ext
  category
  uploaderId
  uploaderName
  createdAt
  modifiedAt
  lastEditor {
    id
    name
    email
  }
  description {
    value
    source
  }
  tags {
    name
    source
  }
  people
  place
  date
  myRole
  drive {
    id
    name
    kind
    myRole
    members {
      person {
        id
      }
    }
  }
  shares {
    ...ShareEntry
  }
  links {
    ...LinkEntry
  }
}
    fragment LinkEntry on Link {
  id
  expiresAt
  createdAt
  createdBy {
    id
    name
    email
  }
}
fragment ShareEntry on Share {
  id
  person {
    id
    name
    email
  }
  email
  pending
  role
  sharedBy {
    id
    name
  }
  sharedAt
  via {
    id
    name
  }
}`, {"fragmentName":"ItemDetails"}) as unknown as TypedDocumentString<ItemDetailsFragment, unknown>;
export const TrashEntryFragmentDoc = new TypedDocumentString(`
    fragment TrashEntry on Item {
  id
  kind
  name
  driveId
  size
  category
  path {
    id
    name
  }
  trashedAt
  purgesAt
  trashedBy {
    id
    name
    email
  }
}
    `, {"fragmentName":"TrashEntry"}) as unknown as TypedDocumentString<TrashEntryFragment, unknown>;
export const DrivesDocument = new TypedDocumentString(`
    query Drives {
  drives {
    id
    kind
    name
    myRole
    members {
      person {
        id
        name
        email
      }
    }
  }
}
    `) as unknown as TypedDocumentString<DrivesQuery, DrivesQueryVariables>;
export const MeDocument = new TypedDocumentString(`
    query Me {
  me {
    id
    email
    name
    isAdmin
  }
}
    `) as unknown as TypedDocumentString<MeQuery, MeQueryVariables>;
export const FolderDocument = new TypedDocumentString(`
    query Folder($driveId: ID!, $id: ID, $sort: SortInput, $after: String) {
  folder(driveId: $driveId, id: $id, sort: $sort, after: $after) {
    myRole
    drive {
      id
      name
      kind
      myRole
    }
    folder {
      id
      name
      contentsPrivate
      path {
        id
        name
      }
    }
    items {
      id
      kind
      name
      size
      category
      ext
      modifiedAt
      uploaderName
      skipContents
      thumbnailUrl
    }
    nextCursor
  }
}
    `) as unknown as TypedDocumentString<FolderQuery, FolderQueryVariables>;
export const CreateFolderPathDocument = new TypedDocumentString(`
    mutation CreateFolderPath($driveId: ID!, $parentId: ID, $path: String!) {
  createFolderPath(driveId: $driveId, parentId: $parentId, path: $path) {
    id
  }
}
    `) as unknown as TypedDocumentString<CreateFolderPathMutation, CreateFolderPathMutationVariables>;
export const CreateFolderDocument = new TypedDocumentString(`
    mutation CreateFolder($driveId: ID!, $parentId: ID, $name: String!) {
  createFolder(driveId: $driveId, parentId: $parentId, name: $name) {
    id
    name
  }
}
    `) as unknown as TypedDocumentString<CreateFolderMutation, CreateFolderMutationVariables>;
export const DriveDetailsDocument = new TypedDocumentString(`
    query DriveDetails($id: ID!) {
  drive(id: $id) {
    ...DriveDetails
  }
}
    fragment DriveDetails on Drive {
  id
  kind
  name
  myRole
  members {
    person {
      id
      name
      email
    }
    role
    addedAt
  }
  pendingMembers {
    email
    role
    addedAt
  }
}`) as unknown as TypedDocumentString<DriveDetailsQuery, DriveDetailsQueryVariables>;
export const UsersDocument = new TypedDocumentString(`
    query Users($q: String) {
  users(q: $q) {
    id
    name
    email
  }
}
    `) as unknown as TypedDocumentString<UsersQuery, UsersQueryVariables>;
export const CreateSharedDriveDocument = new TypedDocumentString(`
    mutation CreateSharedDrive($name: String!) {
  createSharedDrive(name: $name) {
    ...DriveDetails
  }
}
    fragment DriveDetails on Drive {
  id
  kind
  name
  myRole
  members {
    person {
      id
      name
      email
    }
    role
    addedAt
  }
  pendingMembers {
    email
    role
    addedAt
  }
}`) as unknown as TypedDocumentString<CreateSharedDriveMutation, CreateSharedDriveMutationVariables>;
export const RenameDriveDocument = new TypedDocumentString(`
    mutation RenameDrive($id: ID!, $name: String!) {
  renameDrive(id: $id, name: $name) {
    ...DriveDetails
  }
}
    fragment DriveDetails on Drive {
  id
  kind
  name
  myRole
  members {
    person {
      id
      name
      email
    }
    role
    addedAt
  }
  pendingMembers {
    email
    role
    addedAt
  }
}`) as unknown as TypedDocumentString<RenameDriveMutation, RenameDriveMutationVariables>;
export const SetMemberDocument = new TypedDocumentString(`
    mutation SetMember($driveId: ID!, $user: PrincipalInput!, $role: DriveRole) {
  setMember(driveId: $driveId, user: $user, role: $role) {
    ...DriveDetails
  }
}
    fragment DriveDetails on Drive {
  id
  kind
  name
  myRole
  members {
    person {
      id
      name
      email
    }
    role
    addedAt
  }
  pendingMembers {
    email
    role
    addedAt
  }
}`) as unknown as TypedDocumentString<SetMemberMutation, SetMemberMutationVariables>;
export const BeginUploadDocument = new TypedDocumentString(`
    mutation BeginUpload($input: BeginUploadInput!) {
  beginUpload(input: $input) {
    item {
      id
      name
    }
    method
    url
    contentType
    partSize
    partCount
  }
}
    `) as unknown as TypedDocumentString<BeginUploadMutation, BeginUploadMutationVariables>;
export const SignPartsDocument = new TypedDocumentString(`
    mutation SignParts($itemId: ID!, $partNumbers: [Int!]!) {
  signParts(itemId: $itemId, partNumbers: $partNumbers) {
    partNumber
    url
  }
}
    `) as unknown as TypedDocumentString<SignPartsMutation, SignPartsMutationVariables>;
export const CompleteUploadDocument = new TypedDocumentString(`
    mutation CompleteUpload($itemId: ID!, $parts: [PartInput!]) {
  completeUpload(itemId: $itemId, parts: $parts) {
    id
    name
  }
}
    `) as unknown as TypedDocumentString<CompleteUploadMutation, CompleteUploadMutationVariables>;
export const AbortUploadDocument = new TypedDocumentString(`
    mutation AbortUpload($itemId: ID!) {
  abortUpload(itemId: $itemId)
}
    `) as unknown as TypedDocumentString<AbortUploadMutation, AbortUploadMutationVariables>;
export const SearchDocument = new TypedDocumentString(`
    query Search($q: String!, $after: String) {
  search(q: $q, after: $after) {
    text
    applied {
      ignored
    }
    hits {
      driveName
      item {
        id
        kind
        name
        driveId
        parentId
        category
        size
        modifiedAt
        uploaderName
        path {
          id
          name
        }
        drive {
          myRole
        }
      }
      highlights {
        field
        parts {
          text
          hit
        }
      }
    }
    nextCursor
  }
}
    `) as unknown as TypedDocumentString<SearchQuery, SearchQueryVariables>;
export const CreateLinkDocument = new TypedDocumentString(`
    mutation CreateLink($itemId: ID!, $expiresAt: DateTime!) {
  createLink(itemId: $itemId, expiresAt: $expiresAt) {
    token
    link {
      ...LinkEntry
    }
  }
}
    fragment LinkEntry on Link {
  id
  expiresAt
  createdAt
  createdBy {
    id
    name
    email
  }
}`) as unknown as TypedDocumentString<CreateLinkMutation, CreateLinkMutationVariables>;
export const RevokeLinkDocument = new TypedDocumentString(`
    mutation RevokeLink($id: ID!) {
  revokeLink(id: $id) {
    ...LinkEntry
  }
}
    fragment LinkEntry on Link {
  id
  expiresAt
  createdAt
  createdBy {
    id
    name
    email
  }
}`) as unknown as TypedDocumentString<RevokeLinkMutation, RevokeLinkMutationVariables>;
export const ShareDocument = new TypedDocumentString(`
    mutation Share($itemId: ID!, $user: PrincipalInput!, $role: ShareRole) {
  share(itemId: $itemId, user: $user, role: $role) {
    ...ShareEntry
  }
}
    fragment ShareEntry on Share {
  id
  person {
    id
    name
    email
  }
  email
  pending
  role
  sharedBy {
    id
    name
  }
  sharedAt
  via {
    id
    name
  }
}`) as unknown as TypedDocumentString<ShareMutation, ShareMutationVariables>;
export const SharedWithMeDocument = new TypedDocumentString(`
    query SharedWithMe($after: String) {
  sharedWithMe(after: $after) {
    entries {
      role
      sharedAt
      sharedBy {
        id
        name
        email
      }
      item {
        id
        kind
        name
        driveId
        size
        ext
        category
        modifiedAt
      }
    }
    nextCursor
  }
}
    `) as unknown as TypedDocumentString<SharedWithMeQuery, SharedWithMeQueryVariables>;
export const ItemDocument = new TypedDocumentString(`
    query Item($id: ID!) {
  item(id: $id) {
    ...ItemDetails
  }
}
    fragment ItemDetails on Item {
  id
  kind
  name
  contents {
    files
    bytes
  }
  processing {
    status
    ai
    error
    canRetry
  }
  hasText
  skipContents
  contentsPrivate
  contentsPrivateFrom {
    id
    name
  }
  thumbnailUrl(size: LARGE)
  driveId
  parentId
  path {
    id
    name
  }
  size
  mimeType
  ext
  category
  uploaderId
  uploaderName
  createdAt
  modifiedAt
  lastEditor {
    id
    name
    email
  }
  description {
    value
    source
  }
  tags {
    name
    source
  }
  people
  place
  date
  myRole
  drive {
    id
    name
    kind
    myRole
    members {
      person {
        id
      }
    }
  }
  shares {
    ...ShareEntry
  }
  links {
    ...LinkEntry
  }
}
fragment LinkEntry on Link {
  id
  expiresAt
  createdAt
  createdBy {
    id
    name
    email
  }
}
fragment ShareEntry on Share {
  id
  person {
    id
    name
    email
  }
  email
  pending
  role
  sharedBy {
    id
    name
  }
  sharedAt
  via {
    id
    name
  }
}`) as unknown as TypedDocumentString<ItemQuery, ItemQueryVariables>;
export const RenameItemDocument = new TypedDocumentString(`
    mutation RenameItem($id: ID!, $name: String!) {
  renameItem(id: $id, name: $name) {
    ...ItemDetails
  }
}
    fragment ItemDetails on Item {
  id
  kind
  name
  contents {
    files
    bytes
  }
  processing {
    status
    ai
    error
    canRetry
  }
  hasText
  skipContents
  contentsPrivate
  contentsPrivateFrom {
    id
    name
  }
  thumbnailUrl(size: LARGE)
  driveId
  parentId
  path {
    id
    name
  }
  size
  mimeType
  ext
  category
  uploaderId
  uploaderName
  createdAt
  modifiedAt
  lastEditor {
    id
    name
    email
  }
  description {
    value
    source
  }
  tags {
    name
    source
  }
  people
  place
  date
  myRole
  drive {
    id
    name
    kind
    myRole
    members {
      person {
        id
      }
    }
  }
  shares {
    ...ShareEntry
  }
  links {
    ...LinkEntry
  }
}
fragment LinkEntry on Link {
  id
  expiresAt
  createdAt
  createdBy {
    id
    name
    email
  }
}
fragment ShareEntry on Share {
  id
  person {
    id
    name
    email
  }
  email
  pending
  role
  sharedBy {
    id
    name
  }
  sharedAt
  via {
    id
    name
  }
}`) as unknown as TypedDocumentString<RenameItemMutation, RenameItemMutationVariables>;
export const MoveItemsDocument = new TypedDocumentString(`
    mutation MoveItems($ids: [ID!]!, $driveId: ID!, $parentId: ID) {
  moveItems(ids: $ids, driveId: $driveId, parentId: $parentId) {
    ...ItemDetails
  }
}
    fragment ItemDetails on Item {
  id
  kind
  name
  contents {
    files
    bytes
  }
  processing {
    status
    ai
    error
    canRetry
  }
  hasText
  skipContents
  contentsPrivate
  contentsPrivateFrom {
    id
    name
  }
  thumbnailUrl(size: LARGE)
  driveId
  parentId
  path {
    id
    name
  }
  size
  mimeType
  ext
  category
  uploaderId
  uploaderName
  createdAt
  modifiedAt
  lastEditor {
    id
    name
    email
  }
  description {
    value
    source
  }
  tags {
    name
    source
  }
  people
  place
  date
  myRole
  drive {
    id
    name
    kind
    myRole
    members {
      person {
        id
      }
    }
  }
  shares {
    ...ShareEntry
  }
  links {
    ...LinkEntry
  }
}
fragment LinkEntry on Link {
  id
  expiresAt
  createdAt
  createdBy {
    id
    name
    email
  }
}
fragment ShareEntry on Share {
  id
  person {
    id
    name
    email
  }
  email
  pending
  role
  sharedBy {
    id
    name
  }
  sharedAt
  via {
    id
    name
  }
}`) as unknown as TypedDocumentString<MoveItemsMutation, MoveItemsMutationVariables>;
export const UpdateMetadataDocument = new TypedDocumentString(`
    mutation UpdateMetadata($id: ID!, $input: MetadataInput!) {
  updateMetadata(id: $id, input: $input) {
    ...ItemDetails
  }
}
    fragment ItemDetails on Item {
  id
  kind
  name
  contents {
    files
    bytes
  }
  processing {
    status
    ai
    error
    canRetry
  }
  hasText
  skipContents
  contentsPrivate
  contentsPrivateFrom {
    id
    name
  }
  thumbnailUrl(size: LARGE)
  driveId
  parentId
  path {
    id
    name
  }
  size
  mimeType
  ext
  category
  uploaderId
  uploaderName
  createdAt
  modifiedAt
  lastEditor {
    id
    name
    email
  }
  description {
    value
    source
  }
  tags {
    name
    source
  }
  people
  place
  date
  myRole
  drive {
    id
    name
    kind
    myRole
    members {
      person {
        id
      }
    }
  }
  shares {
    ...ShareEntry
  }
  links {
    ...LinkEntry
  }
}
fragment LinkEntry on Link {
  id
  expiresAt
  createdAt
  createdBy {
    id
    name
    email
  }
}
fragment ShareEntry on Share {
  id
  person {
    id
    name
    email
  }
  email
  pending
  role
  sharedBy {
    id
    name
  }
  sharedAt
  via {
    id
    name
  }
}`) as unknown as TypedDocumentString<UpdateMetadataMutation, UpdateMetadataMutationVariables>;
export const ZipManifestDocument = new TypedDocumentString(`
    query ZipManifest($folderId: ID!, $after: String) {
  zipManifest(folderId: $folderId, after: $after) {
    folderName
    totalFiles
    totalBytes
    next
    entries {
      id
      path
      size
      url
      modifiedAt
    }
  }
}
    `) as unknown as TypedDocumentString<ZipManifestQuery, ZipManifestQueryVariables>;
export const DownloadUrlDocument = new TypedDocumentString(`
    query DownloadUrl($id: ID!, $inline: Boolean) {
  downloadUrl(id: $id, inline: $inline) {
    url
    expiresAt
    inline
    contentType
  }
}
    `) as unknown as TypedDocumentString<DownloadUrlQuery, DownloadUrlQueryVariables>;
export const TrashDocument = new TypedDocumentString(`
    query Trash($driveId: ID!, $after: String) {
  trash(driveId: $driveId, after: $after) {
    myRole
    drive {
      id
      name
      kind
    }
    items {
      ...TrashEntry
    }
    nextCursor
  }
}
    fragment TrashEntry on Item {
  id
  kind
  name
  driveId
  size
  category
  path {
    id
    name
  }
  trashedAt
  purgesAt
  trashedBy {
    id
    name
    email
  }
}`) as unknown as TypedDocumentString<TrashQuery, TrashQueryVariables>;
export const DeletedDrivesDocument = new TypedDocumentString(`
    query DeletedDrives {
  deletedDrives {
    id
    name
    deletedAt
    purgesAt
  }
}
    `) as unknown as TypedDocumentString<DeletedDrivesQuery, DeletedDrivesQueryVariables>;
export const TrashItemsDocument = new TypedDocumentString(`
    mutation TrashItems($ids: [ID!]!) {
  trashItems(ids: $ids)
}
    `) as unknown as TypedDocumentString<TrashItemsMutation, TrashItemsMutationVariables>;
export const RestoreItemsDocument = new TypedDocumentString(`
    mutation RestoreItems($ids: [ID!]!) {
  restoreItems(ids: $ids)
}
    `) as unknown as TypedDocumentString<RestoreItemsMutation, RestoreItemsMutationVariables>;
export const DeleteForeverDocument = new TypedDocumentString(`
    mutation DeleteForever($ids: [ID!]!) {
  deleteForever(ids: $ids)
}
    `) as unknown as TypedDocumentString<DeleteForeverMutation, DeleteForeverMutationVariables>;
export const DeleteDriveDocument = new TypedDocumentString(`
    mutation DeleteDrive($id: ID!) {
  deleteDrive(id: $id)
}
    `) as unknown as TypedDocumentString<DeleteDriveMutation, DeleteDriveMutationVariables>;
export const RestoreDriveDocument = new TypedDocumentString(`
    mutation RestoreDrive($id: ID!) {
  restoreDrive(id: $id) {
    id
  }
}
    `) as unknown as TypedDocumentString<RestoreDriveMutation, RestoreDriveMutationVariables>;
export const RecentDocument = new TypedDocumentString(`
    query Recent($byMe: Boolean, $after: String) {
  recent(byMe: $byMe, after: $after) {
    items {
      id
      kind
      name
      driveId
      size
      ext
      category
      modifiedAt
      uploaderName
      path {
        id
        name
      }
      lastEditor {
        id
        name
        email
      }
      drive {
        id
        name
        kind
        myRole
      }
    }
    nextCursor
  }
}
    `) as unknown as TypedDocumentString<RecentQuery, RecentQueryVariables>;
export const StorageDocument = new TypedDocumentString(`
    query Storage {
  storage {
    total
    allDrives
    database
    drives {
      id
      name
      kind
      bytesUsed
    }
  }
}
    `) as unknown as TypedDocumentString<StorageQuery, StorageQueryVariables>;
export const SetSkipContentsDocument = new TypedDocumentString(`
    mutation SetSkipContents($id: ID!, $skip: Boolean!) {
  setSkipContents(id: $id, skip: $skip) {
    ...ItemDetails
  }
}
    fragment ItemDetails on Item {
  id
  kind
  name
  contents {
    files
    bytes
  }
  processing {
    status
    ai
    error
    canRetry
  }
  hasText
  skipContents
  contentsPrivate
  contentsPrivateFrom {
    id
    name
  }
  thumbnailUrl(size: LARGE)
  driveId
  parentId
  path {
    id
    name
  }
  size
  mimeType
  ext
  category
  uploaderId
  uploaderName
  createdAt
  modifiedAt
  lastEditor {
    id
    name
    email
  }
  description {
    value
    source
  }
  tags {
    name
    source
  }
  people
  place
  date
  myRole
  drive {
    id
    name
    kind
    myRole
    members {
      person {
        id
      }
    }
  }
  shares {
    ...ShareEntry
  }
  links {
    ...LinkEntry
  }
}
fragment LinkEntry on Link {
  id
  expiresAt
  createdAt
  createdBy {
    id
    name
    email
  }
}
fragment ShareEntry on Share {
  id
  person {
    id
    name
    email
  }
  email
  pending
  role
  sharedBy {
    id
    name
  }
  sharedAt
  via {
    id
    name
  }
}`) as unknown as TypedDocumentString<SetSkipContentsMutation, SetSkipContentsMutationVariables>;
export const RetryProcessingDocument = new TypedDocumentString(`
    mutation RetryProcessing($id: ID!) {
  retryProcessing(id: $id) {
    ...ItemDetails
  }
}
    fragment ItemDetails on Item {
  id
  kind
  name
  contents {
    files
    bytes
  }
  processing {
    status
    ai
    error
    canRetry
  }
  hasText
  skipContents
  contentsPrivate
  contentsPrivateFrom {
    id
    name
  }
  thumbnailUrl(size: LARGE)
  driveId
  parentId
  path {
    id
    name
  }
  size
  mimeType
  ext
  category
  uploaderId
  uploaderName
  createdAt
  modifiedAt
  lastEditor {
    id
    name
    email
  }
  description {
    value
    source
  }
  tags {
    name
    source
  }
  people
  place
  date
  myRole
  drive {
    id
    name
    kind
    myRole
    members {
      person {
        id
      }
    }
  }
  shares {
    ...ShareEntry
  }
  links {
    ...LinkEntry
  }
}
fragment LinkEntry on Link {
  id
  expiresAt
  createdAt
  createdBy {
    id
    name
    email
  }
}
fragment ShareEntry on Share {
  id
  person {
    id
    name
    email
  }
  email
  pending
  role
  sharedBy {
    id
    name
  }
  sharedAt
  via {
    id
    name
  }
}`) as unknown as TypedDocumentString<RetryProcessingMutation, RetryProcessingMutationVariables>;