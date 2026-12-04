import { FeedbackPage } from '@/components/feedback/FeedbackPage';
import { MobileWebRouteMenu } from '@/components/shell/MobileWebRouteMenu';
import { withActorRoute } from '@/relay/ActorRouteBoundary';

function FeedbackRoute() {
  return (
    <>
      <MobileWebRouteMenu />
      <FeedbackPage />
    </>
  );
}

export default withActorRoute(FeedbackRoute);
