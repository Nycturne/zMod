import { redirect } from 'next/navigation';
import DashboardNav from '../../components/DashboardNav';
import OwnerMemberManager from '../../components/OwnerMemberManager';
import { requireOwnerUser } from '../../lib/auth';

export const dynamic = 'force-dynamic';

export default async function OwnerPage() {
  const auth = await requireOwnerUser();

  if (auth.status === 401) {
    redirect('/login');
  }

  if (auth.status === 403) {
    return (
      <main className="shell">
        <DashboardNav isOwner={false} />
        <section className="card">
          <span className="pill">403 Forbidden</span>
          <h2>Owner Authorization Required</h2>
          <p className="muted">
            Discord roles such as Manager or Server Staff do not grant website owner privileges.
            Access is restricted exclusively to the configured <code>ZENYTH_OWNER_DISCORD_ID</code>.
          </p>
        </section>
      </main>
    );
  }

  return <OwnerMemberManager />;
}
