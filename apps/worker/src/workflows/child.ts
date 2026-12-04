import { executeChild, patched, startChild } from '@temporalio/workflow';
import type {
  WorkflowDefinition,
  WorkflowDefinitionWithLegacyId,
} from '@kosmo/core/temporal/client';
import type {
  ChildWorkflowHandle,
  ChildWorkflowOptions,
  WithWorkflowArgs,
  Workflow,
  WorkflowResultType,
} from '@temporalio/workflow';

type ChildWorkflowCallOptions<T extends Workflow> = WithWorkflowArgs<
  T,
  Omit<ChildWorkflowOptions, 'typeInfo'> & { typeInfo?: never }
>;

type RunChildWorkflowOptions<T extends Workflow, Mode extends 'start' | 'execute'> = Omit<
  ChildWorkflowCallOptions<T>,
  'workflowId'
> & {
  readonly mode: Mode;
};

export function withHashedWorkflowIdPatch<T extends Workflow>(
  definition: WorkflowDefinitionWithLegacyId<T>,
): WorkflowDefinition<T> {
  return patched('hashed-remote-workflow-id-v1')
    ? definition
    : { ...definition, workflowIdFromArgs: definition.legacyWorkflowIdFromArgs };
}

export function runChildWorkflow<T extends Workflow>(
  definition: WorkflowDefinition<T>,
  options: RunChildWorkflowOptions<T, 'start'>,
): Promise<ChildWorkflowHandle<T>>;
export function runChildWorkflow<T extends Workflow>(
  definition: WorkflowDefinition<T>,
  options: RunChildWorkflowOptions<T, 'execute'>,
): Promise<WorkflowResultType<T>>;
export async function runChildWorkflow<T extends Workflow>(
  definition: WorkflowDefinition<T>,
  { mode, ...childOptions }: RunChildWorkflowOptions<T, 'start' | 'execute'>,
): Promise<ChildWorkflowHandle<T> | WorkflowResultType<T>> {
  const args = (childOptions.args ?? []) as Parameters<T>;
  const options = {
    ...childOptions,
    workflowId: definition.workflowIdFromArgs(...args),
  } as ChildWorkflowCallOptions<T>;

  if (mode === 'start') {
    if (typeof definition.workflow === 'string') {
      return startChild<T>(definition.workflow, options);
    }

    return startChild(definition.workflow, options);
  }

  if (typeof definition.workflow === 'string') {
    return executeChild<T>(definition.workflow, options);
  }

  return executeChild(definition.workflow, options);
}
