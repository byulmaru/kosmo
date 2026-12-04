import { TimelineRoute } from '@/components/timeline/TimelineRoute';
import { withActorRoute } from '@/relay/ActorRouteBoundary';

function FederatedRoute() {
  return <TimelineRoute initialTab="federated" />;
}

export default withActorRoute(FederatedRoute);
