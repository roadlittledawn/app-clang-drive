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
    "\n  query Folder($driveId: ID!, $id: ID, $sort: SortInput, $after: String) {\n    folder(driveId: $driveId, id: $id, sort: $sort, after: $after) {\n      myRole\n      drive {\n        id\n        name\n        kind\n        myRole\n      }\n      folder {\n        id\n        name\n        contentsPrivate\n        path {\n          id\n          name\n        }\n      }\n      items {\n        id\n        kind\n        name\n        size\n        category\n        ext\n        modifiedAt\n        uploaderName\n        skipContents\n        thumbnailUrl\n      }\n      nextCursor\n    }\n  }\n": typeof types.FolderDocument,
    "\n  mutation CreateFolderPath($driveId: ID!, $parentId: ID, $path: String!) {\n    createFolderPath(driveId: $driveId, parentId: $parentId, path: $path) {\n      id\n    }\n  }\n": typeof types.CreateFolderPathDocument,
    "\n  mutation CreateFolder($driveId: ID!, $parentId: ID, $name: String!) {\n    createFolder(driveId: $driveId, parentId: $parentId, name: $name) {\n      id\n      name\n    }\n  }\n": typeof types.CreateFolderDocument,
    "\n  query DriveDetails($id: ID!) {\n    drive(id: $id) {\n      ...DriveDetails\n    }\n  }\n": typeof types.DriveDetailsDocument,
    "\n  fragment DriveDetails on Drive {\n    id\n    kind\n    name\n    myRole\n    members {\n      person {\n        id\n        name\n        email\n      }\n      role\n      addedAt\n    }\n    pendingMembers {\n      email\n      role\n      addedAt\n    }\n  }\n": typeof types.DriveDetailsFragmentDoc,
    "\n  query Users($q: String) {\n    users(q: $q) {\n      id\n      name\n      email\n    }\n  }\n": typeof types.UsersDocument,
    "\n  mutation CreateSharedDrive($name: String!) {\n    createSharedDrive(name: $name) {\n      ...DriveDetails\n    }\n  }\n": typeof types.CreateSharedDriveDocument,
    "\n  mutation RenameDrive($id: ID!, $name: String!) {\n    renameDrive(id: $id, name: $name) {\n      ...DriveDetails\n    }\n  }\n": typeof types.RenameDriveDocument,
    "\n  mutation SetMember($driveId: ID!, $user: PrincipalInput!, $role: DriveRole) {\n    setMember(driveId: $driveId, user: $user, role: $role) {\n      ...DriveDetails\n    }\n  }\n": typeof types.SetMemberDocument,
    "\n  mutation BeginUpload($input: BeginUploadInput!) {\n    beginUpload(input: $input) {\n      item {\n        id\n        name\n      }\n      method\n      url\n      contentType\n      partSize\n      partCount\n    }\n  }\n": typeof types.BeginUploadDocument,
    "\n  mutation SignParts($itemId: ID!, $partNumbers: [Int!]!) {\n    signParts(itemId: $itemId, partNumbers: $partNumbers) {\n      partNumber\n      url\n    }\n  }\n": typeof types.SignPartsDocument,
    "\n  mutation CompleteUpload($itemId: ID!, $parts: [PartInput!]) {\n    completeUpload(itemId: $itemId, parts: $parts) {\n      id\n      name\n    }\n  }\n": typeof types.CompleteUploadDocument,
    "\n  mutation AbortUpload($itemId: ID!) {\n    abortUpload(itemId: $itemId)\n  }\n": typeof types.AbortUploadDocument,
    "\n  query Search($q: String!, $after: String) {\n    search(q: $q, after: $after) {\n      text\n      applied {\n        ignored\n      }\n      hits {\n        driveName\n        item {\n          id\n          kind\n          name\n          driveId\n          parentId\n          category\n          size\n          modifiedAt\n          uploaderName\n          path {\n            id\n            name\n          }\n          drive {\n            myRole\n          }\n        }\n        highlights {\n          field\n          parts {\n            text\n            hit\n          }\n        }\n      }\n      nextCursor\n    }\n  }\n": typeof types.SearchDocument,
    "\n  fragment ItemDetails on Item {\n    id\n    kind\n    name\n    contents {\n      files\n      bytes\n    }\n    processing {\n      status\n      ai\n      error\n      canRetry\n    }\n    hasText\n    skipContents\n    contentsPrivate\n    contentsPrivateFrom {\n      id\n      name\n    }\n    thumbnailUrl(size: LARGE)\n    driveId\n    parentId\n    path {\n      id\n      name\n    }\n    size\n    mimeType\n    ext\n    category\n    uploaderId\n    uploaderName\n    createdAt\n    modifiedAt\n    lastEditor {\n      id\n      name\n      email\n    }\n    description {\n      value\n      source\n    }\n    tags {\n      name\n      source\n    }\n    people\n    place\n    date\n    myRole\n    drive {\n      id\n      name\n      kind\n      myRole\n      members {\n        person {\n          id\n        }\n      }\n    }\n    shares {\n      ...ShareEntry\n    }\n    links {\n      ...LinkEntry\n    }\n  }\n": typeof types.ItemDetailsFragmentDoc,
    "\n  fragment LinkEntry on Link {\n    id\n    expiresAt\n    createdAt\n    createdBy {\n      id\n      name\n      email\n    }\n  }\n": typeof types.LinkEntryFragmentDoc,
    "\n  mutation CreateLink($itemId: ID!, $expiresAt: DateTime!) {\n    createLink(itemId: $itemId, expiresAt: $expiresAt) {\n      token\n      link {\n        ...LinkEntry\n      }\n    }\n  }\n": typeof types.CreateLinkDocument,
    "\n  mutation RevokeLink($id: ID!) {\n    revokeLink(id: $id) {\n      ...LinkEntry\n    }\n  }\n": typeof types.RevokeLinkDocument,
    "\n  fragment ShareEntry on Share {\n    id\n    person {\n      id\n      name\n      email\n    }\n    email\n    pending\n    role\n    sharedBy {\n      id\n      name\n    }\n    sharedAt\n    via {\n      id\n      name\n    }\n  }\n": typeof types.ShareEntryFragmentDoc,
    "\n  mutation Share($itemId: ID!, $user: PrincipalInput!, $role: ShareRole) {\n    share(itemId: $itemId, user: $user, role: $role) {\n      ...ShareEntry\n    }\n  }\n": typeof types.ShareDocument,
    "\n  query SharedWithMe($after: String) {\n    sharedWithMe(after: $after) {\n      entries {\n        role\n        sharedAt\n        sharedBy {\n          id\n          name\n          email\n        }\n        item {\n          id\n          kind\n          name\n          driveId\n          size\n          ext\n          category\n          modifiedAt\n        }\n      }\n      nextCursor\n    }\n  }\n": typeof types.SharedWithMeDocument,
    "\n  query Item($id: ID!) {\n    item(id: $id) {\n      ...ItemDetails\n    }\n  }\n": typeof types.ItemDocument,
    "\n  mutation RenameItem($id: ID!, $name: String!) {\n    renameItem(id: $id, name: $name) {\n      ...ItemDetails\n    }\n  }\n": typeof types.RenameItemDocument,
    "\n  mutation MoveItems($ids: [ID!]!, $driveId: ID!, $parentId: ID) {\n    moveItems(ids: $ids, driveId: $driveId, parentId: $parentId) {\n      ...ItemDetails\n    }\n  }\n": typeof types.MoveItemsDocument,
    "\n  mutation UpdateMetadata($id: ID!, $input: MetadataInput!) {\n    updateMetadata(id: $id, input: $input) {\n      ...ItemDetails\n    }\n  }\n": typeof types.UpdateMetadataDocument,
    "\n  query ZipManifest($folderId: ID!, $after: String) {\n    zipManifest(folderId: $folderId, after: $after) {\n      folderName\n      totalFiles\n      totalBytes\n      next\n      entries {\n        id\n        path\n        size\n        url\n        modifiedAt\n      }\n    }\n  }\n": typeof types.ZipManifestDocument,
    "\n  query DownloadUrl($id: ID!, $inline: Boolean) {\n    downloadUrl(id: $id, inline: $inline) {\n      url\n      expiresAt\n      inline\n      contentType\n    }\n  }\n": typeof types.DownloadUrlDocument,
    "\n  fragment TrashEntry on Item {\n    id\n    kind\n    name\n    driveId\n    size\n    category\n    path {\n      id\n      name\n    }\n    trashedAt\n    purgesAt\n    trashedBy {\n      id\n      name\n      email\n    }\n  }\n": typeof types.TrashEntryFragmentDoc,
    "\n  query Trash($driveId: ID!, $after: String) {\n    trash(driveId: $driveId, after: $after) {\n      myRole\n      drive {\n        id\n        name\n        kind\n      }\n      items {\n        ...TrashEntry\n      }\n      nextCursor\n    }\n  }\n": typeof types.TrashDocument,
    "\n  query DeletedDrives {\n    deletedDrives {\n      id\n      name\n      deletedAt\n      purgesAt\n    }\n  }\n": typeof types.DeletedDrivesDocument,
    "\n  mutation TrashItems($ids: [ID!]!) {\n    trashItems(ids: $ids)\n  }\n": typeof types.TrashItemsDocument,
    "\n  mutation RestoreItems($ids: [ID!]!) {\n    restoreItems(ids: $ids)\n  }\n": typeof types.RestoreItemsDocument,
    "\n  mutation DeleteForever($ids: [ID!]!) {\n    deleteForever(ids: $ids)\n  }\n": typeof types.DeleteForeverDocument,
    "\n  mutation DeleteDrive($id: ID!) {\n    deleteDrive(id: $id)\n  }\n": typeof types.DeleteDriveDocument,
    "\n  mutation RestoreDrive($id: ID!) {\n    restoreDrive(id: $id) {\n      id\n    }\n  }\n": typeof types.RestoreDriveDocument,
    "\n  query Recent($byMe: Boolean, $after: String) {\n    recent(byMe: $byMe, after: $after) {\n      items {\n        id\n        kind\n        name\n        driveId\n        size\n        ext\n        category\n        modifiedAt\n        uploaderName\n        path {\n          id\n          name\n        }\n        lastEditor {\n          id\n          name\n          email\n        }\n        drive {\n          id\n          name\n          kind\n          myRole\n        }\n      }\n      nextCursor\n    }\n  }\n": typeof types.RecentDocument,
    "\n  query Storage {\n    storage {\n      total\n      allDrives\n      database\n      drives {\n        id\n        name\n        kind\n        bytesUsed\n      }\n    }\n  }\n": typeof types.StorageDocument,
    "\n  mutation SetSkipContents($id: ID!, $skip: Boolean!) {\n    setSkipContents(id: $id, skip: $skip) {\n      ...ItemDetails\n    }\n  }\n": typeof types.SetSkipContentsDocument,
    "\n  mutation RetryProcessing($id: ID!) {\n    retryProcessing(id: $id) {\n      ...ItemDetails\n    }\n  }\n": typeof types.RetryProcessingDocument,
};
const documents: Documents = {
    "\n  query Drives {\n    drives {\n      id\n      kind\n      name\n      myRole\n      members {\n        person {\n          id\n          name\n          email\n        }\n      }\n    }\n  }\n": types.DrivesDocument,
    "\n  query Me {\n    me {\n      id\n      email\n      name\n      isAdmin\n    }\n  }\n": types.MeDocument,
    "\n  query Folder($driveId: ID!, $id: ID, $sort: SortInput, $after: String) {\n    folder(driveId: $driveId, id: $id, sort: $sort, after: $after) {\n      myRole\n      drive {\n        id\n        name\n        kind\n        myRole\n      }\n      folder {\n        id\n        name\n        contentsPrivate\n        path {\n          id\n          name\n        }\n      }\n      items {\n        id\n        kind\n        name\n        size\n        category\n        ext\n        modifiedAt\n        uploaderName\n        skipContents\n        thumbnailUrl\n      }\n      nextCursor\n    }\n  }\n": types.FolderDocument,
    "\n  mutation CreateFolderPath($driveId: ID!, $parentId: ID, $path: String!) {\n    createFolderPath(driveId: $driveId, parentId: $parentId, path: $path) {\n      id\n    }\n  }\n": types.CreateFolderPathDocument,
    "\n  mutation CreateFolder($driveId: ID!, $parentId: ID, $name: String!) {\n    createFolder(driveId: $driveId, parentId: $parentId, name: $name) {\n      id\n      name\n    }\n  }\n": types.CreateFolderDocument,
    "\n  query DriveDetails($id: ID!) {\n    drive(id: $id) {\n      ...DriveDetails\n    }\n  }\n": types.DriveDetailsDocument,
    "\n  fragment DriveDetails on Drive {\n    id\n    kind\n    name\n    myRole\n    members {\n      person {\n        id\n        name\n        email\n      }\n      role\n      addedAt\n    }\n    pendingMembers {\n      email\n      role\n      addedAt\n    }\n  }\n": types.DriveDetailsFragmentDoc,
    "\n  query Users($q: String) {\n    users(q: $q) {\n      id\n      name\n      email\n    }\n  }\n": types.UsersDocument,
    "\n  mutation CreateSharedDrive($name: String!) {\n    createSharedDrive(name: $name) {\n      ...DriveDetails\n    }\n  }\n": types.CreateSharedDriveDocument,
    "\n  mutation RenameDrive($id: ID!, $name: String!) {\n    renameDrive(id: $id, name: $name) {\n      ...DriveDetails\n    }\n  }\n": types.RenameDriveDocument,
    "\n  mutation SetMember($driveId: ID!, $user: PrincipalInput!, $role: DriveRole) {\n    setMember(driveId: $driveId, user: $user, role: $role) {\n      ...DriveDetails\n    }\n  }\n": types.SetMemberDocument,
    "\n  mutation BeginUpload($input: BeginUploadInput!) {\n    beginUpload(input: $input) {\n      item {\n        id\n        name\n      }\n      method\n      url\n      contentType\n      partSize\n      partCount\n    }\n  }\n": types.BeginUploadDocument,
    "\n  mutation SignParts($itemId: ID!, $partNumbers: [Int!]!) {\n    signParts(itemId: $itemId, partNumbers: $partNumbers) {\n      partNumber\n      url\n    }\n  }\n": types.SignPartsDocument,
    "\n  mutation CompleteUpload($itemId: ID!, $parts: [PartInput!]) {\n    completeUpload(itemId: $itemId, parts: $parts) {\n      id\n      name\n    }\n  }\n": types.CompleteUploadDocument,
    "\n  mutation AbortUpload($itemId: ID!) {\n    abortUpload(itemId: $itemId)\n  }\n": types.AbortUploadDocument,
    "\n  query Search($q: String!, $after: String) {\n    search(q: $q, after: $after) {\n      text\n      applied {\n        ignored\n      }\n      hits {\n        driveName\n        item {\n          id\n          kind\n          name\n          driveId\n          parentId\n          category\n          size\n          modifiedAt\n          uploaderName\n          path {\n            id\n            name\n          }\n          drive {\n            myRole\n          }\n        }\n        highlights {\n          field\n          parts {\n            text\n            hit\n          }\n        }\n      }\n      nextCursor\n    }\n  }\n": types.SearchDocument,
    "\n  fragment ItemDetails on Item {\n    id\n    kind\n    name\n    contents {\n      files\n      bytes\n    }\n    processing {\n      status\n      ai\n      error\n      canRetry\n    }\n    hasText\n    skipContents\n    contentsPrivate\n    contentsPrivateFrom {\n      id\n      name\n    }\n    thumbnailUrl(size: LARGE)\n    driveId\n    parentId\n    path {\n      id\n      name\n    }\n    size\n    mimeType\n    ext\n    category\n    uploaderId\n    uploaderName\n    createdAt\n    modifiedAt\n    lastEditor {\n      id\n      name\n      email\n    }\n    description {\n      value\n      source\n    }\n    tags {\n      name\n      source\n    }\n    people\n    place\n    date\n    myRole\n    drive {\n      id\n      name\n      kind\n      myRole\n      members {\n        person {\n          id\n        }\n      }\n    }\n    shares {\n      ...ShareEntry\n    }\n    links {\n      ...LinkEntry\n    }\n  }\n": types.ItemDetailsFragmentDoc,
    "\n  fragment LinkEntry on Link {\n    id\n    expiresAt\n    createdAt\n    createdBy {\n      id\n      name\n      email\n    }\n  }\n": types.LinkEntryFragmentDoc,
    "\n  mutation CreateLink($itemId: ID!, $expiresAt: DateTime!) {\n    createLink(itemId: $itemId, expiresAt: $expiresAt) {\n      token\n      link {\n        ...LinkEntry\n      }\n    }\n  }\n": types.CreateLinkDocument,
    "\n  mutation RevokeLink($id: ID!) {\n    revokeLink(id: $id) {\n      ...LinkEntry\n    }\n  }\n": types.RevokeLinkDocument,
    "\n  fragment ShareEntry on Share {\n    id\n    person {\n      id\n      name\n      email\n    }\n    email\n    pending\n    role\n    sharedBy {\n      id\n      name\n    }\n    sharedAt\n    via {\n      id\n      name\n    }\n  }\n": types.ShareEntryFragmentDoc,
    "\n  mutation Share($itemId: ID!, $user: PrincipalInput!, $role: ShareRole) {\n    share(itemId: $itemId, user: $user, role: $role) {\n      ...ShareEntry\n    }\n  }\n": types.ShareDocument,
    "\n  query SharedWithMe($after: String) {\n    sharedWithMe(after: $after) {\n      entries {\n        role\n        sharedAt\n        sharedBy {\n          id\n          name\n          email\n        }\n        item {\n          id\n          kind\n          name\n          driveId\n          size\n          ext\n          category\n          modifiedAt\n        }\n      }\n      nextCursor\n    }\n  }\n": types.SharedWithMeDocument,
    "\n  query Item($id: ID!) {\n    item(id: $id) {\n      ...ItemDetails\n    }\n  }\n": types.ItemDocument,
    "\n  mutation RenameItem($id: ID!, $name: String!) {\n    renameItem(id: $id, name: $name) {\n      ...ItemDetails\n    }\n  }\n": types.RenameItemDocument,
    "\n  mutation MoveItems($ids: [ID!]!, $driveId: ID!, $parentId: ID) {\n    moveItems(ids: $ids, driveId: $driveId, parentId: $parentId) {\n      ...ItemDetails\n    }\n  }\n": types.MoveItemsDocument,
    "\n  mutation UpdateMetadata($id: ID!, $input: MetadataInput!) {\n    updateMetadata(id: $id, input: $input) {\n      ...ItemDetails\n    }\n  }\n": types.UpdateMetadataDocument,
    "\n  query ZipManifest($folderId: ID!, $after: String) {\n    zipManifest(folderId: $folderId, after: $after) {\n      folderName\n      totalFiles\n      totalBytes\n      next\n      entries {\n        id\n        path\n        size\n        url\n        modifiedAt\n      }\n    }\n  }\n": types.ZipManifestDocument,
    "\n  query DownloadUrl($id: ID!, $inline: Boolean) {\n    downloadUrl(id: $id, inline: $inline) {\n      url\n      expiresAt\n      inline\n      contentType\n    }\n  }\n": types.DownloadUrlDocument,
    "\n  fragment TrashEntry on Item {\n    id\n    kind\n    name\n    driveId\n    size\n    category\n    path {\n      id\n      name\n    }\n    trashedAt\n    purgesAt\n    trashedBy {\n      id\n      name\n      email\n    }\n  }\n": types.TrashEntryFragmentDoc,
    "\n  query Trash($driveId: ID!, $after: String) {\n    trash(driveId: $driveId, after: $after) {\n      myRole\n      drive {\n        id\n        name\n        kind\n      }\n      items {\n        ...TrashEntry\n      }\n      nextCursor\n    }\n  }\n": types.TrashDocument,
    "\n  query DeletedDrives {\n    deletedDrives {\n      id\n      name\n      deletedAt\n      purgesAt\n    }\n  }\n": types.DeletedDrivesDocument,
    "\n  mutation TrashItems($ids: [ID!]!) {\n    trashItems(ids: $ids)\n  }\n": types.TrashItemsDocument,
    "\n  mutation RestoreItems($ids: [ID!]!) {\n    restoreItems(ids: $ids)\n  }\n": types.RestoreItemsDocument,
    "\n  mutation DeleteForever($ids: [ID!]!) {\n    deleteForever(ids: $ids)\n  }\n": types.DeleteForeverDocument,
    "\n  mutation DeleteDrive($id: ID!) {\n    deleteDrive(id: $id)\n  }\n": types.DeleteDriveDocument,
    "\n  mutation RestoreDrive($id: ID!) {\n    restoreDrive(id: $id) {\n      id\n    }\n  }\n": types.RestoreDriveDocument,
    "\n  query Recent($byMe: Boolean, $after: String) {\n    recent(byMe: $byMe, after: $after) {\n      items {\n        id\n        kind\n        name\n        driveId\n        size\n        ext\n        category\n        modifiedAt\n        uploaderName\n        path {\n          id\n          name\n        }\n        lastEditor {\n          id\n          name\n          email\n        }\n        drive {\n          id\n          name\n          kind\n          myRole\n        }\n      }\n      nextCursor\n    }\n  }\n": types.RecentDocument,
    "\n  query Storage {\n    storage {\n      total\n      allDrives\n      database\n      drives {\n        id\n        name\n        kind\n        bytesUsed\n      }\n    }\n  }\n": types.StorageDocument,
    "\n  mutation SetSkipContents($id: ID!, $skip: Boolean!) {\n    setSkipContents(id: $id, skip: $skip) {\n      ...ItemDetails\n    }\n  }\n": types.SetSkipContentsDocument,
    "\n  mutation RetryProcessing($id: ID!) {\n    retryProcessing(id: $id) {\n      ...ItemDetails\n    }\n  }\n": types.RetryProcessingDocument,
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
export function graphql(source: "\n  query Folder($driveId: ID!, $id: ID, $sort: SortInput, $after: String) {\n    folder(driveId: $driveId, id: $id, sort: $sort, after: $after) {\n      myRole\n      drive {\n        id\n        name\n        kind\n        myRole\n      }\n      folder {\n        id\n        name\n        contentsPrivate\n        path {\n          id\n          name\n        }\n      }\n      items {\n        id\n        kind\n        name\n        size\n        category\n        ext\n        modifiedAt\n        uploaderName\n        skipContents\n        thumbnailUrl\n      }\n      nextCursor\n    }\n  }\n"): typeof import('./graphql').FolderDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CreateFolderPath($driveId: ID!, $parentId: ID, $path: String!) {\n    createFolderPath(driveId: $driveId, parentId: $parentId, path: $path) {\n      id\n    }\n  }\n"): typeof import('./graphql').CreateFolderPathDocument;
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
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation BeginUpload($input: BeginUploadInput!) {\n    beginUpload(input: $input) {\n      item {\n        id\n        name\n      }\n      method\n      url\n      contentType\n      partSize\n      partCount\n    }\n  }\n"): typeof import('./graphql').BeginUploadDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation SignParts($itemId: ID!, $partNumbers: [Int!]!) {\n    signParts(itemId: $itemId, partNumbers: $partNumbers) {\n      partNumber\n      url\n    }\n  }\n"): typeof import('./graphql').SignPartsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CompleteUpload($itemId: ID!, $parts: [PartInput!]) {\n    completeUpload(itemId: $itemId, parts: $parts) {\n      id\n      name\n    }\n  }\n"): typeof import('./graphql').CompleteUploadDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation AbortUpload($itemId: ID!) {\n    abortUpload(itemId: $itemId)\n  }\n"): typeof import('./graphql').AbortUploadDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Search($q: String!, $after: String) {\n    search(q: $q, after: $after) {\n      text\n      applied {\n        ignored\n      }\n      hits {\n        driveName\n        item {\n          id\n          kind\n          name\n          driveId\n          parentId\n          category\n          size\n          modifiedAt\n          uploaderName\n          path {\n            id\n            name\n          }\n          drive {\n            myRole\n          }\n        }\n        highlights {\n          field\n          parts {\n            text\n            hit\n          }\n        }\n      }\n      nextCursor\n    }\n  }\n"): typeof import('./graphql').SearchDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment ItemDetails on Item {\n    id\n    kind\n    name\n    contents {\n      files\n      bytes\n    }\n    processing {\n      status\n      ai\n      error\n      canRetry\n    }\n    hasText\n    skipContents\n    contentsPrivate\n    contentsPrivateFrom {\n      id\n      name\n    }\n    thumbnailUrl(size: LARGE)\n    driveId\n    parentId\n    path {\n      id\n      name\n    }\n    size\n    mimeType\n    ext\n    category\n    uploaderId\n    uploaderName\n    createdAt\n    modifiedAt\n    lastEditor {\n      id\n      name\n      email\n    }\n    description {\n      value\n      source\n    }\n    tags {\n      name\n      source\n    }\n    people\n    place\n    date\n    myRole\n    drive {\n      id\n      name\n      kind\n      myRole\n      members {\n        person {\n          id\n        }\n      }\n    }\n    shares {\n      ...ShareEntry\n    }\n    links {\n      ...LinkEntry\n    }\n  }\n"): typeof import('./graphql').ItemDetailsFragmentDoc;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment LinkEntry on Link {\n    id\n    expiresAt\n    createdAt\n    createdBy {\n      id\n      name\n      email\n    }\n  }\n"): typeof import('./graphql').LinkEntryFragmentDoc;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CreateLink($itemId: ID!, $expiresAt: DateTime!) {\n    createLink(itemId: $itemId, expiresAt: $expiresAt) {\n      token\n      link {\n        ...LinkEntry\n      }\n    }\n  }\n"): typeof import('./graphql').CreateLinkDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RevokeLink($id: ID!) {\n    revokeLink(id: $id) {\n      ...LinkEntry\n    }\n  }\n"): typeof import('./graphql').RevokeLinkDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment ShareEntry on Share {\n    id\n    person {\n      id\n      name\n      email\n    }\n    email\n    pending\n    role\n    sharedBy {\n      id\n      name\n    }\n    sharedAt\n    via {\n      id\n      name\n    }\n  }\n"): typeof import('./graphql').ShareEntryFragmentDoc;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation Share($itemId: ID!, $user: PrincipalInput!, $role: ShareRole) {\n    share(itemId: $itemId, user: $user, role: $role) {\n      ...ShareEntry\n    }\n  }\n"): typeof import('./graphql').ShareDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query SharedWithMe($after: String) {\n    sharedWithMe(after: $after) {\n      entries {\n        role\n        sharedAt\n        sharedBy {\n          id\n          name\n          email\n        }\n        item {\n          id\n          kind\n          name\n          driveId\n          size\n          ext\n          category\n          modifiedAt\n        }\n      }\n      nextCursor\n    }\n  }\n"): typeof import('./graphql').SharedWithMeDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Item($id: ID!) {\n    item(id: $id) {\n      ...ItemDetails\n    }\n  }\n"): typeof import('./graphql').ItemDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RenameItem($id: ID!, $name: String!) {\n    renameItem(id: $id, name: $name) {\n      ...ItemDetails\n    }\n  }\n"): typeof import('./graphql').RenameItemDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation MoveItems($ids: [ID!]!, $driveId: ID!, $parentId: ID) {\n    moveItems(ids: $ids, driveId: $driveId, parentId: $parentId) {\n      ...ItemDetails\n    }\n  }\n"): typeof import('./graphql').MoveItemsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UpdateMetadata($id: ID!, $input: MetadataInput!) {\n    updateMetadata(id: $id, input: $input) {\n      ...ItemDetails\n    }\n  }\n"): typeof import('./graphql').UpdateMetadataDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query ZipManifest($folderId: ID!, $after: String) {\n    zipManifest(folderId: $folderId, after: $after) {\n      folderName\n      totalFiles\n      totalBytes\n      next\n      entries {\n        id\n        path\n        size\n        url\n        modifiedAt\n      }\n    }\n  }\n"): typeof import('./graphql').ZipManifestDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query DownloadUrl($id: ID!, $inline: Boolean) {\n    downloadUrl(id: $id, inline: $inline) {\n      url\n      expiresAt\n      inline\n      contentType\n    }\n  }\n"): typeof import('./graphql').DownloadUrlDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment TrashEntry on Item {\n    id\n    kind\n    name\n    driveId\n    size\n    category\n    path {\n      id\n      name\n    }\n    trashedAt\n    purgesAt\n    trashedBy {\n      id\n      name\n      email\n    }\n  }\n"): typeof import('./graphql').TrashEntryFragmentDoc;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Trash($driveId: ID!, $after: String) {\n    trash(driveId: $driveId, after: $after) {\n      myRole\n      drive {\n        id\n        name\n        kind\n      }\n      items {\n        ...TrashEntry\n      }\n      nextCursor\n    }\n  }\n"): typeof import('./graphql').TrashDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query DeletedDrives {\n    deletedDrives {\n      id\n      name\n      deletedAt\n      purgesAt\n    }\n  }\n"): typeof import('./graphql').DeletedDrivesDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation TrashItems($ids: [ID!]!) {\n    trashItems(ids: $ids)\n  }\n"): typeof import('./graphql').TrashItemsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RestoreItems($ids: [ID!]!) {\n    restoreItems(ids: $ids)\n  }\n"): typeof import('./graphql').RestoreItemsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation DeleteForever($ids: [ID!]!) {\n    deleteForever(ids: $ids)\n  }\n"): typeof import('./graphql').DeleteForeverDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation DeleteDrive($id: ID!) {\n    deleteDrive(id: $id)\n  }\n"): typeof import('./graphql').DeleteDriveDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RestoreDrive($id: ID!) {\n    restoreDrive(id: $id) {\n      id\n    }\n  }\n"): typeof import('./graphql').RestoreDriveDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Recent($byMe: Boolean, $after: String) {\n    recent(byMe: $byMe, after: $after) {\n      items {\n        id\n        kind\n        name\n        driveId\n        size\n        ext\n        category\n        modifiedAt\n        uploaderName\n        path {\n          id\n          name\n        }\n        lastEditor {\n          id\n          name\n          email\n        }\n        drive {\n          id\n          name\n          kind\n          myRole\n        }\n      }\n      nextCursor\n    }\n  }\n"): typeof import('./graphql').RecentDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Storage {\n    storage {\n      total\n      allDrives\n      database\n      drives {\n        id\n        name\n        kind\n        bytesUsed\n      }\n    }\n  }\n"): typeof import('./graphql').StorageDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation SetSkipContents($id: ID!, $skip: Boolean!) {\n    setSkipContents(id: $id, skip: $skip) {\n      ...ItemDetails\n    }\n  }\n"): typeof import('./graphql').SetSkipContentsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RetryProcessing($id: ID!) {\n    retryProcessing(id: $id) {\n      ...ItemDetails\n    }\n  }\n"): typeof import('./graphql').RetryProcessingDocument;


export function graphql(source: string) {
  return (documents as any)[source] ?? {};
}
