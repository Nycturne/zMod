import crypto from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { PermissionFlagsBits } from 'discord.js';
import { Field } from '../database/firebase.js';
import {
  DEFAULT_REWARDS_TIMEZONE,
  DEFAULT_SHOP_ITEMS,
  getCalendarDayKey
} from './economyConstants.js';

export const ALLOWED_COSMETIC_CATEGORIES = new Set([
  'role',
  'title',
  'badge',
  'frame',
  'color',
  'event_ticket',
  'streak_freeze'
]);

const FORBIDDEN_ITEM_TERMS = /\b(elo|win|rank|admin|mod|moderator|kick|ban|lootbox|loot_box|gacha|xp_boost|level_skip)\b/i;

/**
 * Safety check ensuring no shop item ever sells ELO, wins, ranks, moderator powers, or loot boxes.
 */
export function assertItemSafeAndCosmeticOnly(item) {
  if (!item || !ALLOWED_COSMETIC_CATEGORIES.has(item.category)) {
    throw new Error(`Unsupported or forbidden shop category: ${String(item?.category)}`);
  }
  const combinedText = `${item.id || ''} ${item.name || ''} ${item.description || ''}`;
  if (FORBIDDEN_ITEM_TERMS.test(combinedText)) {
    throw new Error(`Forbidden pay-to-win or competitive keyword in shop item: ${item.id}`);
  }
}

/**
 * Ensure cosmetic Discord roles grant zero server permissions.
 */
export async function applyCosmeticDiscordRoleIfEligible(_guild, _userId, _roleId, _action = 'add') {
  // Policy: Only explicit website actions or manual Discord moderator actions may modify Discord roles.
  return { applied: false, reason: 'automatic_role_changes_disabled' };
}

export async function listShopItems(store, { storeType = null, activeOnly = true } = {}) {
  const snap = await store.shopItems.get();
  let items = snap.empty ? [...DEFAULT_SHOP_ITEMS] : snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  if (activeOnly) items = items.filter((i) => i.active !== false);
  if (storeType) items = items.filter((i) => i.storeType === storeType);
  return items.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
}

/**
 * Purchase an item from the Earnable Token Shop atomically.
 * Validates stock, member balance, per-member limits, non-pay-to-win rules, and records ledger + receipt.
 */
export async function purchaseTokenShopItem(context, {
  userId,
  itemId,
  guild = null,
  nowMs = Date.now(),
  purchaseId = null
}) {
  const { store, configManager } = context;
  const state = configManager ? await configManager.getState() : {};
  if (state.features?.shopEnabled === false) {
    return { purchased: false, reason: 'shop_disabled', message: 'The Token Shop is currently disabled.' };
  }

  const timezone = state.rewards?.timezone || DEFAULT_REWARDS_TIMEZONE;
  const maxFreezes = Math.max(1, Number(state.rewards?.streakFreezeMaxHeld) || 2);
  const itemSnap = await store.shopItems.doc(itemId).get();
  const itemData = itemSnap.exists
    ? { id: itemSnap.id, ...itemSnap.data() }
    : DEFAULT_SHOP_ITEMS.find((i) => i.id === itemId);

  if (!itemData || itemData.active === false) {
    return { purchased: false, reason: 'item_not_found', message: `Item \`${itemId}\` is not available.` };
  }
  if (itemData.storeType !== 'token') {
    return {
      purchased: false,
      reason: 'wrong_store',
      message: 'Premium cosmetics cannot be purchased with earnable Zenyth Tokens.'
    };
  }

  assertItemSafeAndCosmeticOnly(itemData);

  const priceTokens = Math.max(1, Math.round(Number(itemData.priceTokens) || 0));
  const resolvedPurchaseId = purchaseId || `pur_${userId}_${itemData.id}_${crypto.randomUUID().slice(0, 8)}`;
  const isStackable = itemData.category === 'streak_freeze' || itemData.category === 'event_ticket';
  const permanent = !itemData.durationHours;
  const invEntryId = isStackable || !permanent
    ? `${userId}__${itemData.id}`
    : `${userId}__${itemData.id}`;

  const memberRef = store.members.doc(userId);
  const shopItemRef = store.shopItems.doc(itemData.id);
  const invRef = store.inventory.doc(invEntryId);
  const purchaseRef = store.shopPurchases.doc(resolvedPurchaseId);
  const ledgerRef = store.tokenLedger.doc(`spend_${resolvedPurchaseId}`);

  // Query prior completed purchases outside transaction ONLY as upper bound? Wait: we can query inside/before,
  // or check inventory quantity! Even cleaner: query existing purchases count ref in transaction if small, OR track via inv quantity / member-item doc.
  const priorPurchasesSnap = await store.shopPurchases
    .where('discordId', '==', userId)
    .get();

  const txResult = await store.db.runTransaction(async (tx) => {
    const [memberSnap, liveItemSnap, invSnap, purchaseSnap] = await Promise.all([
      tx.get(memberRef),
      tx.get(shopItemRef),
      tx.get(invRef),
      tx.get(purchaseRef)
    ]);

    if (purchaseSnap.exists) {
      return { purchased: false, reason: 'duplicate_purchase', message: 'Duplicate purchase request blocked.' };
    }
    if (!memberSnap.exists || memberSnap.get('isMember') !== true) {
      return { purchased: false, reason: 'not_active_member', message: 'Active Zenyth membership required.' };
    }

    const liveItem = liveItemSnap.exists ? liveItemSnap.data() : itemData;
    if (liveItem.active === false) {
      return { purchased: false, reason: 'item_inactive', message: 'This item is no longer active.' };
    }

    if (liveItem.stock !== null && liveItem.stock !== undefined && Number(liveItem.stock) <= 0) {
      return { purchased: false, reason: 'out_of_stock', message: `**${itemData.name}** is out of stock.` };
    }

    const completedForThisItem = priorPurchasesSnap.docs.filter(
      (d) => d.get('itemId') === itemData.id && d.get('status') === 'completed'
    ).length;

    if (
      liveItem.maxPerMember !== null &&
      liveItem.maxPerMember !== undefined &&
      completedForThisItem >= Number(liveItem.maxPerMember)
    ) {
      return {
        purchased: false,
        reason: 'limit_reached',
        message: `You have reached the purchase limit (${liveItem.maxPerMember}) for **${itemData.name}**.`
      };
    }

    const mData = memberSnap.data();
    if (itemData.category === 'streak_freeze') {
      const held = Math.max(0, Number(mData.streakFreezes) || 0);
      if (held >= maxFreezes) {
        return {
          purchased: false,
          reason: 'max_freezes_held',
          message: `You already hold the maximum ${maxFreezes} Streak Freeze(s).`
        };
      }
    }

    const prevTokens = Math.max(0, Number(mData.tokens) || 0);
    if (prevTokens < priceTokens) {
      return {
        purchased: false,
        reason: 'insufficient_tokens',
        balance: prevTokens,
        required: priceTokens,
        message: `Insufficient Zenyth Tokens: you have **${prevTokens} ZT**, need **${priceTokens} ZT**.`
      };
    }

    const nextTokens = prevTokens - priceTokens;
    const prevSpent = Math.max(0, Number(mData.lifetimeTokensSpent) || 0);

    const memberUpdate = {
      tokens: nextTokens,
      lifetimeTokensSpent: prevSpent + priceTokens,
      updatedAt: Field.serverTimestamp()
    };

    if (itemData.category === 'streak_freeze') {
      memberUpdate.streakFreezes = (Number(mData.streakFreezes) || 0) + 1;
    }

    tx.update(memberRef, memberUpdate);

    if (liveItemSnap.exists) {
      const stockUpdate = {
        soldCount: (Number(liveItem.soldCount) || 0) + 1,
        updatedAt: Field.serverTimestamp()
      };
      if (liveItem.stock !== null && liveItem.stock !== undefined) {
        stockUpdate.stock = Math.max(0, Number(liveItem.stock) - 1);
      }
      tx.update(shopItemRef, stockUpdate);
    }

    const expiresAt = itemData.durationHours
      ? Timestamp.fromMillis(nowMs + Number(itemData.durationHours) * 3600 * 1000)
      : null;

    const prevQty = invSnap.exists && !invSnap.get('expired') ? Math.max(0, Number(invSnap.get('quantity')) || 0) : 0;

    tx.set(
      invRef,
      {
        id: invEntryId,
        discordId: userId,
        itemId: itemData.id,
        itemName: itemData.name,
        category: itemData.category,
        storeType: 'token',
        cosmeticValue: itemData.cosmeticValue ?? itemData.name,
        roleId: itemData.roleId ?? null,
        quantity: isStackable ? prevQty + 1 : 1,
        equipped: invSnap.exists ? Boolean(invSnap.get('equipped')) : false,
        permanent,
        expiresAt,
        expired: false,
        purchaseId: resolvedPurchaseId,
        acquiredAt: Timestamp.fromMillis(nowMs),
        updatedAt: Timestamp.fromMillis(nowMs)
      },
      { merge: true }
    );

    tx.set(purchaseRef, {
      purchaseId: resolvedPurchaseId,
      discordId: userId,
      itemId: itemData.id,
      itemName: itemData.name,
      category: itemData.category,
      storeType: 'token',
      quantity: 1,
      tokensSpent: priceTokens,
      status: 'completed',
      refundedAt: null,
      refundedBy: null,
      refundReason: null,
      createdAt: Timestamp.fromMillis(nowMs)
    });

    tx.set(ledgerRef, {
      txId: `spend_${resolvedPurchaseId}`,
      discordId: userId,
      type: 'debit',
      currency: 'tokens',
      amount: priceTokens,
      balanceAfter: nextTokens,
      source: 'shop_purchase',
      referenceId: resolvedPurchaseId,
      dayKey: getCalendarDayKey(nowMs, timezone),
      note: `Purchased ${itemData.name}`,
      createdAt: Timestamp.fromMillis(nowMs)
    });

    return {
      purchased: true,
      purchaseId: resolvedPurchaseId,
      item: itemData,
      tokensSpent: priceTokens,
      tokensBalance: nextTokens,
      expiresAt: expiresAt ? expiresAt.toMillis() : null
    };
  });

  if (!txResult.purchased) return txResult;

  if (guild && itemData.category === 'role' && itemData.roleId) {
    await applyCosmeticDiscordRoleIfEligible(guild, userId, itemData.roleId, 'add').catch(() => {});
  }

  if (typeof context.onEconomyPurchase === 'function') {
    await context.onEconomyPurchase({ userId, nowMs }).catch(() => {});
  }

  return txResult;
}

export async function listMemberInventory(store, userId, includeExpired = false) {
  const snap = await store.inventory.where('discordId', '==', userId).get();
  const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return includeExpired ? all : all.filter((i) => i.expired !== true);
}

/**
 * Equip or unequip an owned cosmetic item (title, badge, frame, color) safely.
 */
export async function toggleEquipInventoryItem(store, { userId, itemId, equip = true }) {
  const invRef = store.inventory.doc(`${userId}__${itemId}`);
  const memberRef = store.members.doc(userId);

  return store.db.runTransaction(async (tx) => {
    const [invSnap, memberSnap] = await Promise.all([tx.get(invRef), tx.get(memberRef)]);
    if (!invSnap.exists || invSnap.get('expired') === true) {
      throw new Error('Item not found or expired in your inventory.');
    }
    if (!memberSnap.exists) {
      throw new Error('Member profile not found.');
    }

    const inv = invSnap.data();
    const cosmeticKey = inv.category === 'color' ? 'profileColor' : inv.category;
    if (!['title', 'badge', 'frame', 'profileColor'].includes(cosmeticKey)) {
      throw new Error(`Item category "${inv.category}" does not support equipping.`);
    }

    const activeCosmetics = { ...(memberSnap.get('activeCosmetics') || {}) };
    activeCosmetics[cosmeticKey] = equip ? inv.cosmeticValue : null;

    tx.update(invRef, {
      equipped: Boolean(equip),
      updatedAt: Field.serverTimestamp()
    });
    tx.update(memberRef, {
      activeCosmetics,
      updatedAt: Field.serverTimestamp()
    });

    return {
      itemId,
      equipped: Boolean(equip),
      activeCosmetics
    };
  });
}

/**
 * Issue a refund for a completed Token Shop purchase, crediting Zenyth Tokens back
 * and removing the granted cosmetic/streak freeze cleanly.
 */
export async function refundTokenShopPurchase(context, {
  purchaseId,
  actorId,
  reason = 'Owner-issued refund',
  guild = null,
  nowMs = Date.now()
}) {
  const { store } = context;
  const purchaseRef = store.shopPurchases.doc(purchaseId);

  const outcome = await store.db.runTransaction(async (tx) => {
    const pSnap = await tx.get(purchaseRef);
    if (!pSnap.exists) throw new Error(`Purchase \`${purchaseId}\` not found.`);
    const p = pSnap.data();
    if (p.status !== 'completed') {
      throw new Error(`Purchase \`${purchaseId}\` cannot be refunded from status "${p.status}".`);
    }

    const memberRef = store.members.doc(p.discordId);
    const invRef = store.inventory.doc(`${p.discordId}__${p.itemId}`);
    const ledgerRef = store.tokenLedger.doc(`refund_${purchaseId}`);

    const [mSnap, invSnap, lSnap] = await Promise.all([
      tx.get(memberRef),
      tx.get(invRef),
      tx.get(ledgerRef)
    ]);

    if (lSnap.exists) throw new Error('Refund transaction already applied.');
    if (!mSnap.exists) throw new Error('Member profile no longer exists.');

    const refundAmount = Math.max(0, Number(p.tokensSpent) || 0);
    const prevTokens = Math.max(0, Number(mSnap.get('tokens')) || 0);
    const nextTokens = prevTokens + refundAmount;

    const mPatch = {
      tokens: nextTokens,
      lifetimeTokensSpent: Math.max(0, (Number(mSnap.get('lifetimeTokensSpent')) || 0) - refundAmount),
      updatedAt: Field.serverTimestamp()
    };

    if (p.category === 'streak_freeze') {
      mPatch.streakFreezes = Math.max(0, (Number(mSnap.get('streakFreezes')) || 0) - 1);
    }

    tx.update(memberRef, mPatch);
    tx.update(purchaseRef, {
      status: 'refunded',
      refundedAt: Timestamp.fromMillis(nowMs),
      refundedBy: actorId,
      refundReason: String(reason).slice(0, 200)
    });

    if (invSnap.exists) {
      const qty = Math.max(0, Number(invSnap.get('quantity')) || 1) - 1;
      if (qty <= 0) {
        tx.update(invRef, {
          quantity: 0,
          equipped: false,
          expired: true,
          updatedAt: Timestamp.fromMillis(nowMs)
        });
      } else {
        tx.update(invRef, {
          quantity: qty,
          updatedAt: Timestamp.fromMillis(nowMs)
        });
      }
    }

    tx.set(ledgerRef, {
      txId: `refund_${purchaseId}`,
      discordId: p.discordId,
      type: 'refund',
      currency: 'tokens',
      amount: refundAmount,
      balanceAfter: nextTokens,
      source: 'shop_refund',
      referenceId: purchaseId,
      dayKey: getCalendarDayKey(nowMs, DEFAULT_REWARDS_TIMEZONE),
      note: `Refund for ${p.itemName}: ${reason}`,
      createdAt: Timestamp.fromMillis(nowMs)
    });

    return {
      refunded: true,
      purchaseId,
      discordId: p.discordId,
      refundAmount,
      tokensBalance: nextTokens,
      roleId: invSnap.exists ? invSnap.get('roleId') : null,
      category: p.category
    };
  });

  if (guild && outcome.category === 'role' && outcome.roleId) {
    await applyCosmeticDiscordRoleIfEligible(guild, outcome.discordId, outcome.roleId, 'remove').catch(() => {});
  }

  return outcome;
}

/**
 * Scheduled maintenance sweep to expire temporary cosmetics & roles safely.
 */
export async function expireTimedInventoryItems(context, nowMs = Date.now()) {
  const { store, client, env } = context;
  const dueSnap = await store.inventory
    .where('permanent', '==', false)
    .where('expired', '==', false)
    .where('expiresAt', '<=', Timestamp.fromMillis(nowMs))
    .get();

  let expiredCount = 0;
  const guild = client?.guilds?.cache?.get(env?.guildId) ?? null;

  for (const doc of dueSnap.docs) {
    const d = doc.data();
    await doc.ref.update({
      expired: true,
      equipped: false,
      updatedAt: Timestamp.fromMillis(nowMs)
    });
    if (guild && d.category === 'role' && d.roleId) {
      await applyCosmeticDiscordRoleIfEligible(guild, d.discordId, d.roleId, 'remove').catch(() => {});
    }
    expiredCount += 1;
  }

  return expiredCount;
}
