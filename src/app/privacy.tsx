import { PRIVACY } from '../lib/legalText';
import { LegalPage } from '../ui/LegalPage';

// Public page: no sign-in needed (reachable from the app store listing and the settings).
export default function Page() {
  return <LegalPage doc={PRIVACY} />;
}

export { ErrorScreen as ErrorBoundary } from '../ui/ErrorScreen';
