import { Redirect } from 'expo-router';
import { withActorRoute } from '@/relay/ActorRouteBoundary';

function LegacyDefaultPostVisibilityRoute() {
  return <Redirect href="/settings/profile" />;
}

export default withActorRoute(LegacyDefaultPostVisibilityRoute);
