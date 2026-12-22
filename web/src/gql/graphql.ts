/* eslint-disable */
/** Internal type. DO NOT USE DIRECTLY. */
type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
/** Internal type. DO NOT USE DIRECTLY. */
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
import type { DocumentTypeDecoration } from '@graphql-typed-document-node/core';
export type DriveKind =
  | 'PERSONAL'
  | 'SHARED';

export type Role =
  | 'EDITOR'
  | 'MANAGER'
  | 'NONE'
  | 'OWNER'
  | 'VIEWER';

export type DrivesQueryVariables = Exact<{ [key: string]: never; }>;


export type DrivesQuery = { drives: Array<{ id: string, kind: DriveKind, name: string, myRole: Role, members: Array<{ person: { id: string, name: string | null, email: string } }> }> };

export type MeQueryVariables = Exact<{ [key: string]: never; }>;


export type MeQuery = { me: { id: string, email: string, name: string | null, isAdmin: boolean } };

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