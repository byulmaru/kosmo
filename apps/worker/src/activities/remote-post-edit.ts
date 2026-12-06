import { editRemotePostPersisted } from '@kosmo/core/post/persistence';
import type { RemotePostEditInput, RemotePostEditResult } from '@kosmo/core/temporal/workflows';

export const editRemotePostActivity = async (
  input: RemotePostEditInput & { readonly contentId: string },
): Promise<RemotePostEditResult> => editRemotePostPersisted(input);
