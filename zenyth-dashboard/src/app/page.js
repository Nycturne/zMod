import OverviewView from '../components/views/OverviewView';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  return <OverviewView requireAuth={false} />;
}
