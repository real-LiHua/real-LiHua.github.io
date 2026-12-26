import { db } from "sdk";
import { eq } from "sdk/db";

import { commentNotificationSettings } from "../schema.js";

const NOW_SECONDS = () => Math.floor(Date.now() / 1000);

export interface NotificationSettings {
  tgUserId: number;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

/** 读取用户的通知开关。没有记录时视为默认开启（enabled = true）。 */
export const getNotificationSettings = async (tgUserId: number): Promise<NotificationSettings> => {
  const row = await db
    .select({
      createdAt: commentNotificationSettings.createdAt,
      enabled: commentNotificationSettings.enabled,
      tgUserId: commentNotificationSettings.tgUserId,
      updatedAt: commentNotificationSettings.updatedAt,
    })
    .from(commentNotificationSettings)
    .where(eq(commentNotificationSettings.tgUserId, tgUserId))
    .get();

  if (!row) {
    return {
      createdAt: NOW_SECONDS(),
      enabled: true,
      tgUserId,
      updatedAt: NOW_SECONDS(),
    };
  }
  return {
    createdAt: row.createdAt,
    enabled: row.enabled === 1,
    tgUserId: row.tgUserId,
    updatedAt: row.updatedAt,
  };
};

/** 开启或关闭用户的通知。没有记录则插入，已有则更新。 */
export const setNotificationSettings = async (
  tgUserId: number,
  enabled: boolean,
): Promise<void> => {
  const now = NOW_SECONDS();
  const existing = await db
    .select({ tgUserId: commentNotificationSettings.tgUserId })
    .from(commentNotificationSettings)
    .where(eq(commentNotificationSettings.tgUserId, tgUserId))
    .get();

  if (existing) {
    await db
      .update(commentNotificationSettings)
      .set({ enabled: enabled ? 1 : 0, updatedAt: now })
      .where(eq(commentNotificationSettings.tgUserId, tgUserId))
      .run();
  } else {
    await db
      .insert(commentNotificationSettings)
      .values({
        createdAt: now,
        enabled: enabled ? 1 : 0,
        tgUserId,
        updatedAt: now,
      })
      .run();
  }
};

/** 判断用户是否开启评论回复通知（无记录默认开启）。 */
export const isNotificationEnabled = async (tgUserId: number): Promise<boolean> => {
  const settings = await getNotificationSettings(tgUserId);
  return settings.enabled;
};
