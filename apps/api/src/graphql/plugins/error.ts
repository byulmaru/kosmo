import { dev } from '@kosmo/core';
import { FieldError, KosmoError } from '@kosmo/core/error';
import { GRAPHQL_ROOT_FIELD_TAG } from '@kosmo/core/sentry-trace';
import { GraphQLError, Kind } from 'graphql';
import { isAsyncIterable } from 'graphql-yoga';
import { reportError } from '@/sentry';
import type { ExecutionResult, GraphQLErrorExtensions } from 'graphql';
import type { Plugin } from 'graphql-yoga';
import type { UserContext } from '@/context';

const unwrapKosmoError = (error: unknown): KosmoError | null => {
  if (error instanceof KosmoError) {
    return error;
  }

  if (error instanceof GraphQLError && error.originalError) {
    return unwrapKosmoError(error.originalError);
  }

  return null;
};

const getKosmoErrorExtensions = (error: KosmoError): GraphQLErrorExtensions => ({
  code: error.code,
  ...(error instanceof FieldError && error.field ? { field: error.field } : {}),
});

export const getRootFieldName = (graphQLError?: GraphQLError): string | undefined => {
  const node = graphQLError?.nodes?.[0];

  return node?.kind === Kind.FIELD ? node.name.value : undefined;
};

const createUnexpectedGraphQLError = (error: unknown, graphQLError?: GraphQLError) => {
  const originalError =
    graphQLError?.originalError ?? (error instanceof Error ? error : new Error(String(error)));
  const rootField = getRootFieldName(graphQLError);

  reportError(
    originalError,
    rootField ? { tags: { [GRAPHQL_ROOT_FIELD_TAG]: rootField } } : undefined,
  );

  return new GraphQLError(dev ? originalError.message : 'Unexpected error', {
    nodes: graphQLError?.nodes,
    source: graphQLError?.source,
    positions: graphQLError?.positions,
    path: graphQLError?.path,
    extensions: {
      code: 'INTERNAL_SERVER_ERROR',
    },
    originalError: dev ? originalError : undefined,
  });
};

const transformError = (error: unknown): GraphQLError => {
  const graphQLError = error instanceof GraphQLError ? error : undefined;
  const kosmoError = unwrapKosmoError(error);

  if (kosmoError) {
    return new GraphQLError(kosmoError.message, {
      nodes: graphQLError?.nodes,
      source: graphQLError?.source,
      positions: graphQLError?.positions,
      path: graphQLError?.path,
      extensions: getKosmoErrorExtensions(kosmoError),
      originalError: kosmoError,
    });
  }

  if (
    graphQLError &&
    (graphQLError.path === undefined ||
      !graphQLError.originalError ||
      graphQLError.originalError instanceof GraphQLError)
  ) {
    return graphQLError;
  }

  return createUnexpectedGraphQLError(error, graphQLError);
};

const transformExecutionResult = (result: ExecutionResult): ExecutionResult => {
  if (!result.errors?.length) {
    return result;
  }

  return {
    ...result,
    errors: result.errors.map(transformError),
  };
};

export const useError = (): Plugin<UserContext> => ({
  onPluginInit: ({ registerContextErrorHandler }) => {
    registerContextErrorHandler(({ error, setError }) => {
      setError(transformError(error));
    });
  },
  onExecute: () => ({
    onExecuteDone: ({ result, setResult }) => {
      if (isAsyncIterable(result)) {
        return {
          onNext: ({ result, setResult }) => {
            setResult(transformExecutionResult(result));
          },
        };
      }

      setResult(transformExecutionResult(result));
      return;
    },
  }),
  onSubscribe: () => ({
    onSubscribeResult: ({ result, setResult }) => {
      if (isAsyncIterable(result)) {
        return {
          onNext: ({ result, setResult }) => {
            setResult(transformExecutionResult(result));
          },
        };
      }

      setResult(transformExecutionResult(result));
      return;
    },
  }),
});
