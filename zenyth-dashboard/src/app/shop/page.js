'use client';

import { useEffect, useState } from 'react';
import AnimatedNumber from '../../components/AnimatedNumber';
import { useZenythSession } from '../../components/ZenythSessionContext';
import { formatDateTime } from '../../lib/formatters';

export default function ShopPage() {
  const { refreshSession } = useZenythSession();
  const [catalog, setCatalog] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [confirmItem, setConfirmItem] = useState(null);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  async function loadShop() {
    try {
      const res = await fetch('/api/rewards/shop', { cache: 'no-store' });
      if (res.status === 401) {
        setFeedback({ type: 'error', text: 'Please sign in with Discord to access the Zenyth Shop.' });
        setLoading(false);
        return;
      }
      if (!res.ok) throw new Error('Failed loading shop');
      const json = await res.json();
      setCatalog(json);
      setLoading(false);
    } catch {
      setFeedback({ type: 'error', text: 'Failed to load Zenyth Shop catalog.' });
      setLoading(false);
    }
  }

  useEffect(() => {
    loadShop();
  }, []);

  async function confirmPurchase() {
    if (!confirmItem) return;
    const itemId = confirmItem.id;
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
          text: `Unlocked ${json.item?.name} for ${json.tokensSpent} ZT. Receipt: ${json.purchaseId}.`
        });
        await Promise.all([loadShop(), refreshSession()]);
      }
    } catch {
      setFeedback({ type: 'error', text: 'Purchase request failed.' });
    } finally {
      setBusyId('');
      setConfirmItem(null);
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
        await Promise.all([loadShop(), refreshSession()]);
      }
    } catch {
      setFeedback({ type: 'error', text: 'Failed to update cosmetic state.' });
    } finally {
      setBusyId('');
    }
  }

  if (loading) {
    return <main className="shell"><p className="muted">Loading Zenyth Clan Shop…</p></main>;
  }

  if (!catalog) {
    return (
      <main className="shell hero">
        <div className="hero-inner">
          <img src="/assets/zenyth-logo.png" alt="Zenyth" className="hero-emblem" />
          <div className="error-box">{feedback.text || 'Authentication required.'}</div>
          <a href="/api/auth/discord" className="btn">Login with Discord</a>
        </div>
      </main>
    );
  }

  const ownedItemIds = new Set((catalog.inventory || []).map((i) => i.itemId));

  return (
    <main className="shell">
      <div className="controls-bar">
        <div>
          <span className="pill pill-silver">Cosmetic-Only Economy</span>
          <h1 style={{ margin: '10px 0 4px', fontSize: 30, letterSpacing: '-0.02em' }}>Zenyth Clan Shop</h1>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            Unlock profile titles, badges, obsidian frames, and streak recovery items. Zero ELO, wins, or ranks are ever sold.
          </p>
        </div>

        <div className="card" style={{ padding: '12px 18px', borderRadius: 14 }}>
          <div className="muted" style={{ fontSize: 10.5, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
            Available Balance
          </div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 2 }}>
            <AnimatedNumber value={catalog.tokensBalance} suffix=" ZT" />
          </div>
        </div>
      </div>

      {feedback.text ? (
        <div className={feedback.type === 'error' ? 'error-box' : 'notice-box'} style={{ marginBottom: 16 }}>
          {feedback.text}
        </div>
      ) : null}

      <section className="card stagger-card">
        <h2 style={{ margin: '0 0 14px', fontSize: 20 }}>Earnable Token Shop</h2>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))' }}>
          {catalog.tokenItems.map((item) => {
            const affordable = catalog.tokensBalance >= (Number(item.priceTokens) || 0);
            const durLabel = item.durationHours ? `${Math.round(item.durationHours / 24)}d duration` : 'Permanent';
            const ownedSingle = item.maxPerMember === 1 && ownedItemIds.has(item.id);
            return (
              <div
                key={item.id}
                className="card card-interactive"
                style={{
                  background: 'var(--surface-elevated)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 14
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span className="pill">{item.category}</span>
                    <span className="muted" style={{ fontSize: 12 }}>{durLabel}</span>
                  </div>
                  <h3 style={{ margin: '12px 0 6px', fontSize: 17 }}>{item.name}</h3>
                  <p className="muted" style={{ margin: 0, fontSize: 13 }}>{item.description}</p>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
                  <strong style={{ fontSize: 16 }}>{item.priceTokens} ZT</strong>
                  {ownedSingle ? (
                    <span className="pill pill-silver">Owned</span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!affordable || busyId === item.id}
                      onClick={() => setConfirmItem(item)}
                    >
                      {busyId === item.id ? 'Processing…' : affordable ? 'Purchase' : 'Need ZT'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="card stagger-card" style={{ marginTop: 18, animationDelay: '60ms' }}>
        <div className="controls-bar">
          <div>
            <h2 style={{ margin: 0, fontSize: 20 }}>Premium Cosmetic Collection</h2>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>
              {catalog.compliance?.checkoutAllowed
                ? 'Verified payment provider checkout active. Cosmetic-only.'
                : catalog.compliance?.blockReason}
            </p>
          </div>
          <span className="pill">{catalog.compliance?.checkoutAllowed ? 'Checkout Live' : 'Compliance Gated'}</span>
        </div>

        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
          {catalog.premiumItems.map((item) => (
            <div
              key={item.id}
              className="card"
              style={{ background: '#0b0b0d' }}
            >
              <span className="pill">Premium Cosmetic · {item.category}</span>
              <h3 style={{ margin: '10px 0 6px', fontSize: 17 }}>{item.name}</h3>
              <p className="muted" style={{ margin: '0 0 12px', fontSize: 13 }}>{item.description}</p>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>${((Number(item.priceUsdCents) || 0) / 100).toFixed(2)} USD</strong>
                <button type="button" className="btn btn-secondary btn-sm" disabled>
                  {catalog.compliance?.checkoutAllowed ? 'Checkout' : 'Unavailable'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="card stagger-card" style={{ marginTop: 18, animationDelay: '100ms' }}>
        <h2 style={{ margin: '0 0 12px', fontSize: 19 }}>Owned Badges, Titles &amp; Inventory</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Category</th>
                <th>Source</th>
                <th>Qty</th>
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
                            className={`btn btn-sm ${inv.equipped ? '' : 'btn-secondary'}`}
                            disabled={busyId === `equip:${inv.itemId}`}
                            onClick={() => handleEquip(inv.itemId, !inv.equipped)}
                          >
                            {inv.equipped ? 'Unequip' : 'Equip'}
                          </button>
                        ) : (
                          <span className="muted" style={{ fontSize: 12 }}>Consumable</span>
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

      <section className="card stagger-card" style={{ marginTop: 18, animationDelay: '140ms' }}>
        <h2 style={{ margin: '0 0 12px', fontSize: 19 }}>Purchase History</h2>
        <div className="table-wrap">
          <table className="table">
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

      {confirmItem ? (
        <div className="modal-backdrop" onClick={() => !busyId && setConfirmItem(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <span className="pill pill-silver">Confirm Purchase</span>
            <h2 style={{ margin: '12px 0 6px', fontSize: 22 }}>{confirmItem.name}</h2>
            <p className="muted" style={{ margin: '0 0 16px', fontSize: 14 }}>{confirmItem.description}</p>

            <div className="card" style={{ background: '#0b0b0d', padding: 14, marginBottom: 18 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5 }}>
                <span className="muted">Item Cost</span>
                <strong>{confirmItem.priceTokens} ZT</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5, marginTop: 8 }}>
                <span className="muted">Current Balance</span>
                <span>{catalog.tokensBalance} ZT</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                <span className="muted">Remaining Balance</span>
                <strong>{catalog.tokensBalance - (Number(confirmItem.priceTokens) || 0)} ZT</strong>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={Boolean(busyId)}
                onClick={() => setConfirmItem(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn"
                disabled={Boolean(busyId)}
                onClick={confirmPurchase}
              >
                {busyId === confirmItem.id ? 'Processing…' : 'Confirm Purchase'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
