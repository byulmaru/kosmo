import { digest } from './disallowed-module-helper';

export async function disallowedModuleWorkflow(value: string): Promise<string> {
  return digest(value);
}
