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
