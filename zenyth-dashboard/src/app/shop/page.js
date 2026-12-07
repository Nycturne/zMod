'use client';

import { useEffect, useState } from 'react';
import DashboardNav from '../../components/DashboardNav';
import { formatDateTime } from '../../lib/formatters';

export default function ShopPage() {
  const [catalog, setCatalog] = useState(null);
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  async function loadShop() {
    try {
      const [meRes, shopRes] = await Promise.all([
        fetch('/api/me', { cache: 'no-store' }),
        fetch('/api/rewards/shop', { cache: 'no-store' })
      ]);
      if (meRes.status === 401 || shopRes.status === 401) {
        setFeedback({ type: 'error', text: 'Please sign in with Discord to access the Zenyth Shop.' });
        setLoading(false);
        return;
      }
      if (!shopRes.ok) throw new Error('Failed to load shop');
      const meJson = meRes.ok ? await meRes.json() : null;
      const shopJson = await shopRes.json();
      setMe(meJson?.user || null);
      setCatalog(shopJson);
      setLoading(false);
    } catch {
      setFeedback({ type: 'error', text: 'Failed to load Zenyth Shop catalog.' });
      setLoading(false);
    }
  }

  useEffect(() => {
    loadShop();
  }, []);

  async function handleBuy(itemId) {
    setBusyId(itemId);
    setFeedback({ type: '', text: '' });
    try {
      const res = await fetch('/api/rewards/shop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'buy', itemId })
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.message || json.error || 'Purchase failed.' });
      } else {
        setFeedback({
          type: 'ok',
          text: `Purchased ${json.item?.name} for ${json.tokensSpent} ZT. Receipt: ${json.purchaseId}.`
        });
        await loadShop();
      }
    } catch {
      setFeedback({ type: 'error', text: 'Purchase request failed.' });
    } finally {
      setBusyId('');
    }
  }

  async function handleEquip(itemId, equip) {
    setBusyId(`equip:${itemId}`);
    setFeedback({ type: '', text: '' });
    try {
      const res = await fetch('/api/rewards/shop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'equip', itemId, equip })
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Could not update equipped cosmetic.' });
      } else {
        setFeedback({ type: 'ok', text: `${json.equipped ? 'Equipped' : 'Unequipped'} cosmetic item.` });
        await loadShop();
      }
    } catch {
      setFeedback({ type: 'error', text: 'Failed to update cosmetic state.' });
    } finally {
      setBusyId('');
    }
  }

  if (loading) {
    return <main className="shell"><p className="muted">Loading Zenyth Shop…</p></main>;
  }

  if (!catalog) {
    return (
      <main className="shell hero">
        <div className="hero-inner">
          <div className="error-box">{feedback.text || 'Authentication required.'}</div>
          <a href="/api/auth/discord" className="btn">Login with Discord</a>
        </div>
      </main>
    );
  }

  return (
    <main className="shell">
      <DashboardNav isOwner={Boolean(me?.isOwner)} />

      <div className="controls-bar">
        <div>
          <h1 style={{ margin: 0, fontSize: 28 }}>Zenyth Cosmetic Shop & Inventory</h1>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: 14 }}>
            Strictly cosmetic & community perks. Zero ELO, wins, ranks, loot boxes, or moderator powers are ever sold.
          </p>
        </div>
        <div className="pill" style={{ fontSize: 14, padding: '8px 14px' }}>
          Balance: <strong style={{ marginLeft: 6 }}>{catalog.tokensBalance} ZT</strong>
        </div>
      </div>

      {feedback.text ? (
        <div className={feedback.type === 'error' ? 'error-box' : 'notice-box'} style={{ marginBottom: 16 }}>
          {feedback.text}
        </div>
      ) : null}

      <section className="card">
        <h2 style={{ margin: '0 0 14px', fontSize: 20 }}>Earnable Token Shop</h2>
        <div className="grid">
          {catalog.tokenItems.map((item) => {
            const affordable = catalog.tokensBalance >= (Number(item.priceTokens) || 0);
            const durLabel = item.durationHours ? `${Math.round(item.durationHours / 24)}d duration` : 'Permanent';
            return (
              <div
                key={item.id}
                style={{
                  padding: 16,
                  borderRadius: 10,
                  border: '1px solid var(--border)',
                  background: 'var(--surface-elevated)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 12
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span className="pill">{item.category}</span>
                    <span className="muted" style={{ fontSize: 12 }}>{durLabel}</span>
                  </div>
                  <h3 style={{ margin: '10px 0 6px', fontSize: 17 }}>{item.name}</h3>
                  <p className="muted" style={{ margin: 0, fontSize: 13 }}>{item.description}</p>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
                  <strong>{item.priceTokens} ZT</strong>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!affordable || busyId === item.id}
                    onClick={() => handleBuy(item.id)}
                  >
                    {busyId === item.id ? 'Processing…' : affordable ? 'Purchase' : 'Need ZT'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="card" style={{ marginTop: 18 }}>
        <div className="controls-bar">
          <div>
            <h2 style={{ margin: 0, fontSize: 20 }}>Premium Cosmetic Shop (Separated Real-Money Catalog)</h2>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>
              {catalog.compliance?.checkoutAllowed
                ? 'Verified payment provider checkout active. Cosmetic-only.'
                : catalog.compliance?.blockReason}
            </p>
          </div>
          <span className="pill">{catalog.compliance?.checkoutAllowed ? 'Checkout Live' : 'Compliance Gated'}</span>
        </div>

        <div className="grid">
          {catalog.premiumItems.map((item) => (
            <div
              key={item.id}
              style={{
                padding: 16,
                borderRadius: 10,
                border: '1px solid var(--border)',
                background: 'var(--bg)'
              }}
            >
              <span className="pill">Premium Cosmetic · {item.category}</span>
              <h3 style={{ margin: '10px 0 6px', fontSize: 17 }}>{item.name}</h3>
              <p className="muted" style={{ margin: '0 0 12px', fontSize: 13 }}>{item.description}</p>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>${((Number(item.priceUsdCents) || 0) / 100).toFixed(2)} USD</strong>
                <button type="button" className="btn btn-secondary btn-sm" disabled>
                  {catalog.compliance?.checkoutAllowed ? 'Checkout' : 'Unavailable (Region/Compliance Pending)'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="card" style={{ marginTop: 18 }}>
        <h2 style={{ margin: '0 0 12px', fontSize: 18 }}>Your Inventory & Active Cosmetics</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Item</th>
                <th>Category</th>
                <th>Source</th>
                <th>Quantity</th>
                <th>Duration / Expiry</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {catalog.inventory.length === 0 ? (
                <tr><td colSpan={6} className="muted">Your inventory is empty.</td></tr>
              ) : (
                catalog.inventory.map((inv) => {
                  const equippable = ['title', 'badge', 'frame', 'color'].includes(inv.category);
                  return (
                    <tr key={inv.id}>
                      <td><strong>{inv.itemName}</strong></td>
                      <td><span className="pill">{inv.category}</span></td>
                      <td className="muted">{inv.storeType}</td>
                      <td>{inv.quantity}</td>
                      <td className="muted">{inv.permanent ? 'Permanent' : formatDateTime(inv.expiresAt)}</td>
                      <td>
                        {equippable ? (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={busyId === `equip:${inv.itemId}`}
                            onClick={() => handleEquip(inv.itemId, !inv.equipped)}
                          >
                            {inv.equipped ? 'Unequip' : 'Equip'}
                          </button>
                        ) : (
                          <span className="muted" style={{ fontSize: 12 }}>Consumable/Perk</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" style={{ marginTop: 18 }}>
        <h2 style={{ margin: '0 0 12px', fontSize: 18 }}>Purchase History</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Receipt</th>
                <th>Item</th>
                <th>Spent</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {catalog.purchases.length === 0 ? (
                <tr><td colSpan={5} className="muted">No shop purchases recorded yet.</td></tr>
              ) : (
                catalog.purchases.map((p) => (
                  <tr key={p.purchaseId}>
                    <td className="muted">{formatDateTime(p.createdAt)}</td>
                    <td className="muted" style={{ fontSize: 12 }}>{p.purchaseId}</td>
                    <td><strong>{p.itemName}</strong></td>
                    <td>{p.tokensSpent} ZT</td>
                    <td><span className="pill">{p.status}</span></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
