import { EndpointError, db } from "sdk";
import { eq } from "sdk/db";

import { commentNotificationSettings } from "../schema.js";
import { getNotificationSettings, setNotificationSettings } from "../lib/notification-settings.js";
import { notifyError } from "../lib/notify-error.js";

interface EndpointContext {
  initData?: { user?: { id?: unknown } } & Record<string, unknown>;
}

type EndpointInput = Record<string, unknown>;

const requireTgUserId = (ctx: EndpointContext | undefined): number => {
  const user = ctx?.initData?.user;
  const tgUserId = typeof user?.id === "number" && Number.isInteger(user.id) ? user.id : null;
  if (tgUserId === null) {
    throw new EndpointError("User identity is unavailable", { code: "NO_USER" });
  }
  return tgUserId;
};

const normalizeEnabled = (value: unknown): boolean | null => {
  if (typeof value === "boolean") {
    return value;
  }
  if (value === 1 || value === "1" || value === "true") {
    return true;
  }
  if (value === 0 || value === "0" || value === "false") {
    return false;
  }
  return null;
};

export default async function notificationSettings(
  input?: EndpointInput,
  ctx?: EndpointContext,
): Promise<{ enabled: boolean; tgUserId: number }> {
  try {
    const tgUserId = requireTgUserId(ctx);
    const enabled = normalizeEnabled(input?.enabled);

    if (enabled !== null) {
      await setNotificationSettings(tgUserId, enabled);
    }

    const settings = await getNotificationSettings(tgUserId);
    return { enabled: settings.enabled, tgUserId };
  } catch (error) {
    await notifyError("notificationSettings", error);
    throw error;
  }
}
