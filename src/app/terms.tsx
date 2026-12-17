import { TERMS } from '../lib/legalText';
import { LegalPage } from '../ui/LegalPage';

// Public page: no sign-in needed (reachable from the app store listing and the settings).
export default function Page() {
  return <LegalPage doc={TERMS} />;
}

export { ErrorScreen as ErrorBoundary } from '../ui/ErrorScreen';
