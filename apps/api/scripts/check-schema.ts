import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { getNamedType, lexicographicSortSchema, printSchema } from 'graphql';
import type { GraphQLSchema } from 'graphql';

export type MutationPayloadViolation = {
  fieldName: string;
  expectedTypeName: string;
  actualTypeName: string;
};

export function expectedMutationPayloadTypeName(fieldName: string): string {
  return `${fieldName.charAt(0).toUpperCase()}${fieldName.slice(1)}Payload`;
}

// 반환 타입은 NonNull/List를 벗겨서 비교한다. 클라이언트가 payload 이름으로
// mutation 결과 타입을 찾기 때문에 래퍼가 달라도 같은 이름이어야 한다.
export function findMutationPayloadViolations(schema: GraphQLSchema): MutationPayloadViolation[] {
  const mutationType = schema.getMutationType();
  if (!mutationType) {
    return [];
  }

  return Object.values(mutationType.getFields()).flatMap((field) => {
    const expectedTypeName = expectedMutationPayloadTypeName(field.name);
    const actualTypeName = getNamedType(field.type).name;
    if (actualTypeName === expectedTypeName) {
      return [];
    }
    return [{ fieldName: field.name, expectedTypeName, actualTypeName }];
  });
}

async function main(): Promise<void> {
  // 런타임 schema 모듈은 env를 요구하므로 CLI 실행일 때만 로드한다.
  const { schema } = await import('../src/graphql/schema');

  const schemaPath = new URL('../schema.graphql', import.meta.url);
  const committedSchema = await readFile(schemaPath, 'utf8');
  const generatedSchema = `${printSchema(lexicographicSortSchema(schema))}\n`;

  let failed = false;

  if (committedSchema !== generatedSchema) {
    console.error(
      'apps/api/schema.graphql does not match the lexicographically sorted runtime schema.',
    );
    failed = true;
  }

  const violations = findMutationPayloadViolations(schema);
  if (violations.length > 0) {
    console.error('Mutation fields must return <FieldName capitalized>Payload. Offenders:');
    for (const violation of violations) {
      console.error(
        `  - Mutation.${violation.fieldName}: expected ${violation.expectedTypeName}, got ${violation.actualTypeName}`,
      );
    }
    failed = true;
  }

  if (failed) {
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
