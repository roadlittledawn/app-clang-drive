import { graphql } from "@/gql";

export const DrivesQuery = graphql(`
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
`);

export const MeQuery = graphql(`
  query Me {
    me {
      id
      email
      name
      isAdmin
    }
  }
`);

export const FolderQuery = graphql(`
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
`);

export const CreateFolderPathMutation = graphql(`
  mutation CreateFolderPath($driveId: ID!, $parentId: ID, $path: String!) {
    createFolderPath(driveId: $driveId, parentId: $parentId, path: $path) {
      id
    }
  }
`);

export const CreateFolderMutation = graphql(`
  mutation CreateFolder($driveId: ID!, $parentId: ID, $name: String!) {
    createFolder(driveId: $driveId, parentId: $parentId, name: $name) {
      id
      name
    }
  }
`);

export const DriveDetailsQuery = graphql(`
  query DriveDetails($id: ID!) {
    drive(id: $id) {
      ...DriveDetails
    }
  }
`);

export const DriveDetailsFragment = graphql(`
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
`);

export const UsersQuery = graphql(`
  query Users($q: String) {
    users(q: $q) {
      id
      name
      email
    }
  }
`);

export const CreateSharedDriveMutation = graphql(`
  mutation CreateSharedDrive($name: String!) {
    createSharedDrive(name: $name) {
      ...DriveDetails
    }
  }
`);

export const RenameDriveMutation = graphql(`
  mutation RenameDrive($id: ID!, $name: String!) {
    renameDrive(id: $id, name: $name) {
      ...DriveDetails
    }
  }
`);

export const SetMemberMutation = graphql(`
  mutation SetMember($driveId: ID!, $user: PrincipalInput!, $role: DriveRole) {
    setMember(driveId: $driveId, user: $user, role: $role) {
      ...DriveDetails
    }
  }
`);

export const BeginUploadMutation = graphql(`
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
`);

export const SignPartsMutation = graphql(`
  mutation SignParts($itemId: ID!, $partNumbers: [Int!]!) {
    signParts(itemId: $itemId, partNumbers: $partNumbers) {
      partNumber
      url
    }
  }
`);

export const CompleteUploadMutation = graphql(`
  mutation CompleteUpload($itemId: ID!, $parts: [PartInput!]) {
    completeUpload(itemId: $itemId, parts: $parts) {
      id
      name
    }
  }
`);

export const AbortUploadMutation = graphql(`
  mutation AbortUpload($itemId: ID!) {
    abortUpload(itemId: $itemId)
  }
`);

export const SearchQuery = graphql(`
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
`);

export const ItemDetailsFragment = graphql(`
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
`);

export const LinkEntryFragment = graphql(`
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
`);

export const CreateLinkMutation = graphql(`
  mutation CreateLink($itemId: ID!, $expiresAt: DateTime!) {
    createLink(itemId: $itemId, expiresAt: $expiresAt) {
      token
      link {
        ...LinkEntry
      }
    }
  }
`);

export const RevokeLinkMutation = graphql(`
  mutation RevokeLink($id: ID!) {
    revokeLink(id: $id) {
      ...LinkEntry
    }
  }
`);

export const ShareEntryFragment = graphql(`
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
`);

export const ShareMutation = graphql(`
  mutation Share($itemId: ID!, $user: PrincipalInput!, $role: ShareRole) {
    share(itemId: $itemId, user: $user, role: $role) {
      ...ShareEntry
    }
  }
`);

export const SharedWithMeQuery = graphql(`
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
`);

export const ItemQuery = graphql(`
  query Item($id: ID!) {
    item(id: $id) {
      ...ItemDetails
    }
  }
`);

export const RenameItemMutation = graphql(`
  mutation RenameItem($id: ID!, $name: String!) {
    renameItem(id: $id, name: $name) {
      ...ItemDetails
    }
  }
`);

export const MoveItemsMutation = graphql(`
  mutation MoveItems($ids: [ID!]!, $driveId: ID!, $parentId: ID) {
    moveItems(ids: $ids, driveId: $driveId, parentId: $parentId) {
      ...ItemDetails
    }
  }
`);

export const UpdateMetadataMutation = graphql(`
  mutation UpdateMetadata($id: ID!, $input: MetadataInput!) {
    updateMetadata(id: $id, input: $input) {
      ...ItemDetails
    }
  }
`);

export const ZipManifestQuery = graphql(`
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
`);

export const DownloadUrlQuery = graphql(`
  query DownloadUrl($id: ID!, $inline: Boolean) {
    downloadUrl(id: $id, inline: $inline) {
      url
      expiresAt
      inline
      contentType
    }
  }
`);

export const TrashEntryFragment = graphql(`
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
`);

export const TrashQuery = graphql(`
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
`);

export const DeletedDrivesQuery = graphql(`
  query DeletedDrives {
    deletedDrives {
      id
      name
      deletedAt
      purgesAt
    }
  }
`);

export const TrashItemsMutation = graphql(`
  mutation TrashItems($ids: [ID!]!) {
    trashItems(ids: $ids)
  }
`);

export const RestoreItemsMutation = graphql(`
  mutation RestoreItems($ids: [ID!]!) {
    restoreItems(ids: $ids)
  }
`);

export const DeleteForeverMutation = graphql(`
  mutation DeleteForever($ids: [ID!]!) {
    deleteForever(ids: $ids)
  }
`);

export const DeleteDriveMutation = graphql(`
  mutation DeleteDrive($id: ID!) {
    deleteDrive(id: $id)
  }
`);

export const RestoreDriveMutation = graphql(`
  mutation RestoreDrive($id: ID!) {
    restoreDrive(id: $id) {
      id
    }
  }
`);

export const RecentQuery = graphql(`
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
`);

export const StorageQuery = graphql(`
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
`);

export const SetSkipContentsMutation = graphql(`
  mutation SetSkipContents($id: ID!, $skip: Boolean!) {
    setSkipContents(id: $id, skip: $skip) {
      ...ItemDetails
    }
  }
`);

export const RetryProcessingMutation = graphql(`
  mutation RetryProcessing($id: ID!) {
    retryProcessing(id: $id) {
      ...ItemDetails
    }
  }
`);
