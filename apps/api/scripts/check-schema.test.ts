import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSchema } from 'graphql';
import { expectedMutationPayloadTypeName, findMutationPayloadViolations } from './check-schema';

test('expectedMutationPayloadTypeName capitalizes the field name and appends Payload', () => {
  assert.equal(expectedMutationPayloadTypeName('createProfile'), 'CreateProfilePayload');
});

test('findMutationPayloadViolations reports only mutation fields whose return type is not <Field>Payload', () => {
  const schema = buildSchema(`
    type Query {
      ok: String
    }

    type CreateProfilePayload {
      profileId: ID!
    }

    type ProfileDeleted {
      id: ID!
    }

    type Mutation {
      createProfile(handle: String!): CreateProfilePayload!
      deleteProfile(id: ID!): ProfileDeleted
    }
  `);

  assert.deepEqual(findMutationPayloadViolations(schema), [
    {
      fieldName: 'deleteProfile',
      expectedTypeName: 'DeleteProfilePayload',
      actualTypeName: 'ProfileDeleted',
    },
  ]);
});

test('findMutationPayloadViolations unwraps list and non-null wrappers before comparing', () => {
  const schema = buildSchema(`
    type Query {
      ok: String
    }

    type ReorderProfilePostPayload {
      changed: Boolean!
    }

    type Mutation {
      reorderProfilePost: [ReorderProfilePostPayload!]!
    }
  `);

  assert.deepEqual(findMutationPayloadViolations(schema), []);
});

test('findMutationPayloadViolations returns no violations when the schema has no Mutation type', () => {
  const schema = buildSchema(`
    type Query {
      ok: String
    }
  `);

  assert.deepEqual(findMutationPayloadViolations(schema), []);
});
