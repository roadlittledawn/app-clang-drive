/* eslint-disable */
import * as types from './graphql';



/**
 * Map of all GraphQL operations in the project.
 *
 * This map has several performance disadvantages:
 * 1. It is not tree-shakeable, so it will include all operations in the project.
 * 2. It is not minifiable, so the string of a GraphQL query will be multiple times inside the bundle.
 * 3. It does not support dead code elimination, so it will add unused operations.
 *
 * Therefore it is highly recommended to use the babel or swc plugin for production.
 * Learn more about it here: https://the-guild.dev/graphql/codegen/plugins/presets/preset-client#reducing-bundle-size
 */
type Documents = {
    "\n  query Drives {\n    drives {\n      id\n      kind\n      name\n      myRole\n      members {\n        person {\n          id\n          name\n          email\n        }\n      }\n    }\n  }\n": typeof types.DrivesDocument,
    "\n  query Me {\n    me {\n      id\n      email\n      name\n      isAdmin\n    }\n  }\n": typeof types.MeDocument,
    "\n  query Folder($driveId: ID!, $id: ID, $sort: SortInput, $after: String) {\n    folder(driveId: $driveId, id: $id, sort: $sort, after: $after) {\n      myRole\n      drive {\n        id\n        name\n        kind\n      }\n      folder {\n        id\n        name\n        path {\n          id\n          name\n        }\n      }\n      items {\n        id\n        kind\n        name\n        size\n        category\n        ext\n        modifiedAt\n        uploaderName\n      }\n      nextCursor\n    }\n  }\n": typeof types.FolderDocument,
    "\n  mutation CreateFolder($driveId: ID!, $parentId: ID, $name: String!) {\n    createFolder(driveId: $driveId, parentId: $parentId, name: $name) {\n      id\n      name\n    }\n  }\n": typeof types.CreateFolderDocument,
};
const documents: Documents = {
    "\n  query Drives {\n    drives {\n      id\n      kind\n      name\n      myRole\n      members {\n        person {\n          id\n          name\n          email\n        }\n      }\n    }\n  }\n": types.DrivesDocument,
    "\n  query Me {\n    me {\n      id\n      email\n      name\n      isAdmin\n    }\n  }\n": types.MeDocument,
    "\n  query Folder($driveId: ID!, $id: ID, $sort: SortInput, $after: String) {\n    folder(driveId: $driveId, id: $id, sort: $sort, after: $after) {\n      myRole\n      drive {\n        id\n        name\n        kind\n      }\n      folder {\n        id\n        name\n        path {\n          id\n          name\n        }\n      }\n      items {\n        id\n        kind\n        name\n        size\n        category\n        ext\n        modifiedAt\n        uploaderName\n      }\n      nextCursor\n    }\n  }\n": types.FolderDocument,
    "\n  mutation CreateFolder($driveId: ID!, $parentId: ID, $name: String!) {\n    createFolder(driveId: $driveId, parentId: $parentId, name: $name) {\n      id\n      name\n    }\n  }\n": types.CreateFolderDocument,
};

/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Drives {\n    drives {\n      id\n      kind\n      name\n      myRole\n      members {\n        person {\n          id\n          name\n          email\n        }\n      }\n    }\n  }\n"): typeof import('./graphql').DrivesDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Me {\n    me {\n      id\n      email\n      name\n      isAdmin\n    }\n  }\n"): typeof import('./graphql').MeDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Folder($driveId: ID!, $id: ID, $sort: SortInput, $after: String) {\n    folder(driveId: $driveId, id: $id, sort: $sort, after: $after) {\n      myRole\n      drive {\n        id\n        name\n        kind\n      }\n      folder {\n        id\n        name\n        path {\n          id\n          name\n        }\n      }\n      items {\n        id\n        kind\n        name\n        size\n        category\n        ext\n        modifiedAt\n        uploaderName\n      }\n      nextCursor\n    }\n  }\n"): typeof import('./graphql').FolderDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CreateFolder($driveId: ID!, $parentId: ID, $name: String!) {\n    createFolder(driveId: $driveId, parentId: $parentId, name: $name) {\n      id\n      name\n    }\n  }\n"): typeof import('./graphql').CreateFolderDocument;


export function graphql(source: string) {
  return (documents as any)[source] ?? {};
}
