const db = require('../config/db');

async function getOverview(shopId) {
  const [purchaseRows, pointRows, rewardRows, redemptionRows] = await Promise.all([
    db.query(
      `SELECT
         COUNT(*) AS purchase_count,
         COALESCE(SUM(amount_paise), 0) AS total_sales_paise
       FROM purchases
       WHERE shop_id = ?`,
      [shopId],
    ),

    db.query(
      `SELECT COALESCE(SUM(pa.points), 0) AS points_issued
       FROM point_awards pa
       INNER JOIN purchases p ON p.id = pa.purchase_id
       WHERE p.shop_id = ?
         AND pa.status IN ('CONFIRMED', 'SIMULATED')`,
      [shopId],
    ),

    db.query(
      `SELECT
         COUNT(*) AS total_rewards,
         COALESCE(SUM(is_active = 1), 0) AS active_rewards
       FROM rewards
       WHERE shop_id = ?`,
      [shopId],
    ),

    db.query(
      `SELECT
         COUNT(*) AS total_redemptions,
         COALESCE(SUM(r.status IN ('PENDING', 'CONFIRMED', 'SIMULATED')), 0)
           AS pending_fulfillment,
         COALESCE(SUM(r.status = 'FULFILLED'), 0) AS fulfilled
       FROM redemptions r
       INNER JOIN rewards rw ON rw.id = r.reward_id
       WHERE rw.shop_id = ?`,
      [shopId],
    ),
  ]);

  const purchases = purchaseRows[0];
  const points = pointRows[0];
  const rewards = rewardRows[0];
  const redemptions = redemptionRows[0];

  return {
    shopId,
    sales: {
      purchaseCount: Number(purchases.purchase_count),
      totalSalesInr: Number((Number(purchases.total_sales_paise) / 100).toFixed(2)),
    },
    points: {
      totalIssued: Number(points.points_issued),
    },
    rewards: {
      total: Number(rewards.total_rewards),
      active: Number(rewards.active_rewards),
    },
    redemptions: {
      total: Number(redemptions.total_redemptions),
      pendingFulfillment: Number(redemptions.pending_fulfillment),
      fulfilled: Number(redemptions.fulfilled),
    },
  };
}

module.exports = { getOverview };