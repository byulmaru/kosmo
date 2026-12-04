import { Redirect, useRouter } from 'expo-router';
import {
  FirstProfileOnboardingStepBoundary,
  useFirstProfileOnboarding,
} from '@/components/onboarding/FirstProfileOnboardingRoute';
import { FirstProfileTagDiscoveryRoute } from '@/components/onboarding/FirstProfileTagDiscoveryRoute';

export default function FirstProfileDiscoveryRoute() {
  return (
    <FirstProfileOnboardingStepBoundary>
      <FirstProfileDiscoveryContent />
    </FirstProfileOnboardingStepBoundary>
  );
}

function FirstProfileDiscoveryContent() {
  const flow = useFirstProfileOnboarding();
  const router = useRouter();
  if (!flow.createdProfile || !flow.profileSelected || flow.result.kind !== 'success') {
    return <Redirect href="/first-profile/handle" />;
  }
  return (
    <FirstProfileTagDiscoveryRoute
      empty={<Redirect href="/home" />}
      onContinue={() => router.replace('/home')}
      profileId={flow.createdProfile.id}
    />
  );
}
