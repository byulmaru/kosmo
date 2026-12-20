import type { DeploymentChannel } from './public';

export type NativeChannel = DeploymentChannel;

export function getNativeDeploymentChannel(): NativeChannel | null {
  return null;
}

export const switchNativeChannel: (
  targetChannel: NativeChannel,
  clearSession: () => Promise<void>,
) => Promise<'failed'> = async () => 'failed';
