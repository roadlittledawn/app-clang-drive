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
    "\n  query DriveDetails($id: ID!) {\n    drive(id: $id) {\n      ...DriveDetails\n    }\n  }\n": typeof types.DriveDetailsDocument,
    "\n  fragment DriveDetails on Drive {\n    id\n    kind\n    name\n    myRole\n    members {\n      person {\n        id\n        name\n        email\n      }\n      role\n      addedAt\n    }\n    pendingMembers {\n      email\n      role\n      addedAt\n    }\n  }\n": typeof types.DriveDetailsFragmentDoc,
    "\n  query Users($q: String) {\n    users(q: $q) {\n      id\n      name\n      email\n    }\n  }\n": typeof types.UsersDocument,
    "\n  mutation CreateSharedDrive($name: String!) {\n    createSharedDrive(name: $name) {\n      ...DriveDetails\n    }\n  }\n": typeof types.CreateSharedDriveDocument,
    "\n  mutation RenameDrive($id: ID!, $name: String!) {\n    renameDrive(id: $id, name: $name) {\n      ...DriveDetails\n    }\n  }\n": typeof types.RenameDriveDocument,
    "\n  mutation SetMember($driveId: ID!, $user: PrincipalInput!, $role: DriveRole) {\n    setMember(driveId: $driveId, user: $user, role: $role) {\n      ...DriveDetails\n    }\n  }\n": typeof types.SetMemberDocument,
};
const documents: Documents = {
    "\n  query Drives {\n    drives {\n      id\n      kind\n      name\n      myRole\n      members {\n        person {\n          id\n          name\n          email\n        }\n      }\n    }\n  }\n": types.DrivesDocument,
    "\n  query Me {\n    me {\n      id\n      email\n      name\n      isAdmin\n    }\n  }\n": types.MeDocument,
    "\n  query Folder($driveId: ID!, $id: ID, $sort: SortInput, $after: String) {\n    folder(driveId: $driveId, id: $id, sort: $sort, after: $after) {\n      myRole\n      drive {\n        id\n        name\n        kind\n      }\n      folder {\n        id\n        name\n        path {\n          id\n          name\n        }\n      }\n      items {\n        id\n        kind\n        name\n        size\n        category\n        ext\n        modifiedAt\n        uploaderName\n      }\n      nextCursor\n    }\n  }\n": types.FolderDocument,
    "\n  mutation CreateFolder($driveId: ID!, $parentId: ID, $name: String!) {\n    createFolder(driveId: $driveId, parentId: $parentId, name: $name) {\n      id\n      name\n    }\n  }\n": types.CreateFolderDocument,
    "\n  query DriveDetails($id: ID!) {\n    drive(id: $id) {\n      ...DriveDetails\n    }\n  }\n": types.DriveDetailsDocument,
    "\n  fragment DriveDetails on Drive {\n    id\n    kind\n    name\n    myRole\n    members {\n      person {\n        id\n        name\n        email\n      }\n      role\n      addedAt\n    }\n    pendingMembers {\n      email\n      role\n      addedAt\n    }\n  }\n": types.DriveDetailsFragmentDoc,
    "\n  query Users($q: String) {\n    users(q: $q) {\n      id\n      name\n      email\n    }\n  }\n": types.UsersDocument,
    "\n  mutation CreateSharedDrive($name: String!) {\n    createSharedDrive(name: $name) {\n      ...DriveDetails\n    }\n  }\n": types.CreateSharedDriveDocument,
    "\n  mutation RenameDrive($id: ID!, $name: String!) {\n    renameDrive(id: $id, name: $name) {\n      ...DriveDetails\n    }\n  }\n": types.RenameDriveDocument,
    "\n  mutation SetMember($driveId: ID!, $user: PrincipalInput!, $role: DriveRole) {\n    setMember(driveId: $driveId, user: $user, role: $role) {\n      ...DriveDetails\n    }\n  }\n": types.SetMemberDocument,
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
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query DriveDetails($id: ID!) {\n    drive(id: $id) {\n      ...DriveDetails\n    }\n  }\n"): typeof import('./graphql').DriveDetailsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment DriveDetails on Drive {\n    id\n    kind\n    name\n    myRole\n    members {\n      person {\n        id\n        name\n        email\n      }\n      role\n      addedAt\n    }\n    pendingMembers {\n      email\n      role\n      addedAt\n    }\n  }\n"): typeof import('./graphql').DriveDetailsFragmentDoc;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Users($q: String) {\n    users(q: $q) {\n      id\n      name\n      email\n    }\n  }\n"): typeof import('./graphql').UsersDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CreateSharedDrive($name: String!) {\n    createSharedDrive(name: $name) {\n      ...DriveDetails\n    }\n  }\n"): typeof import('./graphql').CreateSharedDriveDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RenameDrive($id: ID!, $name: String!) {\n    renameDrive(id: $id, name: $name) {\n      ...DriveDetails\n    }\n  }\n"): typeof import('./graphql').RenameDriveDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation SetMember($driveId: ID!, $user: PrincipalInput!, $role: DriveRole) {\n    setMember(driveId: $driveId, user: $user, role: $role) {\n      ...DriveDetails\n    }\n  }\n"): typeof import('./graphql').SetMemberDocument;


export function graphql(source: string) {
  return (documents as any)[source] ?? {};
}
