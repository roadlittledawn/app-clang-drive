/* eslint-disable */
/** Internal type. DO NOT USE DIRECTLY. */
type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
/** Internal type. DO NOT USE DIRECTLY. */
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
import type { DocumentTypeDecoration } from '@graphql-typed-document-node/core';
export type DriveKind =
  | 'PERSONAL'
  | 'SHARED';

export type ItemKind =
  | 'FILE'
  | 'FOLDER';

export type Role =
  | 'EDITOR'
  | 'MANAGER'
  | 'NONE'
  | 'OWNER'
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


export type FolderQuery = { folder: { myRole: Role, nextCursor: string | null, drive: { id: string, name: string, kind: DriveKind }, folder: { id: string, name: string, path: Array<{ id: string, name: string }> } | null, items: Array<{ id: string, kind: ItemKind, name: string, size: number | null, category: string | null, ext: string | null, modifiedAt: string, uploaderName: string }> } };

export type CreateFolderMutationVariables = Exact<{
  driveId: string | number;
  parentId?: string | number | null | undefined;
  name: string;
}>;


export type CreateFolderMutation = { createFolder: { id: string, name: string } };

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
    }
    folder {
      id
      name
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
    }
    nextCursor
  }
}
    `) as unknown as TypedDocumentString<FolderQuery, FolderQueryVariables>;
export const CreateFolderDocument = new TypedDocumentString(`
    mutation CreateFolder($driveId: ID!, $parentId: ID, $name: String!) {
  createFolder(driveId: $driveId, parentId: $parentId, name: $name) {
    id
    name
  }
}
    `) as unknown as TypedDocumentString<CreateFolderMutation, CreateFolderMutationVariables>;