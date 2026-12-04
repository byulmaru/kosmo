import { TimelineRoute } from '@/components/timeline/TimelineRoute';
import { withActorRoute } from '@/relay/ActorRouteBoundary';

function LocalRoute() {
  return <TimelineRoute initialTab="local" />;
}

export default withActorRoute(LocalRoute);
