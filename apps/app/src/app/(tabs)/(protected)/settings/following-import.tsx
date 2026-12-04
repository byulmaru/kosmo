import { Redirect } from 'expo-router';
import { withActorRoute } from '@/relay/ActorRouteBoundary';

function LegacySettingsFollowingImportRoute() {
  return <Redirect href="/settings/profile-migration" />;
}

export default withActorRoute(LegacySettingsFollowingImportRoute);
