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
