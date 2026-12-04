import { TimelineRoute } from '@/components/timeline/TimelineRoute';
import { withActorRoute } from '@/relay/ActorRouteBoundary';

function HomeRoute() {
  return <TimelineRoute initialTab="home" />;
}

export default withActorRoute(HomeRoute);
