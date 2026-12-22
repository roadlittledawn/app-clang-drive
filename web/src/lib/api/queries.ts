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
