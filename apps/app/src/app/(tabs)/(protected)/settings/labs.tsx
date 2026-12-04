import { Redirect } from 'expo-router';
import { withActorRoute } from '@/relay/ActorRouteBoundary';

function LegacySettingsLabsRoute() {
  return <Redirect href="/settings/natural-language-mute" />;
}

export default withActorRoute(LegacySettingsLabsRoute);
