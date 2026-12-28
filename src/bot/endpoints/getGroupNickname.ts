import { EndpointError, api } from "sdk";

import { notifyError } from "../lib/notify-error.js";

const GROUP_ID = -1_002_025_381_790,
  IN_GROUP_STATUSES = new Set(["creator", "administrator", "member", "restricted"]);

const getErrorMessage = (error: unknown): string => {
  if (typeof error === "object" && error !== null && "description" in error) {
    const { description } = error;
    if (typeof description === "string") {
      return description;
    }
  }
  return "membership check failed";
};

const isUserObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const nicknameOf = (user: unknown): string => {
  if (!isUserObject(user)) {
    return "未知用户";
  }
  const { first_name: firstName, last_name: lastName, username } = user;
  const first = typeof firstName === "string" ? firstName.trim() : "";
  const last = typeof lastName === "string" ? lastName.trim() : "";
  const full = [first, last].filter(Boolean).join(" ").trim();
  if (full !== "") {
    return full;
  }
  const normalizedUsername = typeof username === "string" ? username.trim() : "";
  if (normalizedUsername !== "") {
    return `@${normalizedUsername}`;
  }
  return "未知用户";
};

interface TelegramUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface GroupNicknameResult {
  error?: string;
  inGroup: boolean;
  nickname: string;
  status: string;
}

interface EndpointContext {
  initData?: { user?: TelegramUser } & Record<string, unknown>;
}

type EndpointInput = Record<string, unknown>;

async function checkMembership(userId: number): Promise<{
  inGroup: boolean;
  status: string;
}> {
  const member = await api.getChatMember({ chat_id: GROUP_ID, user_id: userId });
  const status = typeof member?.status === "string" ? member.status : "";
  return { inGroup: IN_GROUP_STATUSES.has(status), status };
}

const resolveCheckFailure = (error: unknown, nickname: string): GroupNicknameResult => ({
  error: getErrorMessage(error),
  inGroup: false,
  nickname,
  status: "unknown",
});

async function resolveGroupStatus(
  user: TelegramUser,
  nickname: string,
): Promise<GroupNicknameResult> {
  try {
    const { inGroup, status } = await checkMembership(user.id);
    return { inGroup, nickname, status };
  } catch (error) {
    await notifyError("getGroupNickname:membership", error);
    return resolveCheckFailure(error, nickname);
  }
}

export default async function getGroupNickname(
  _input?: EndpointInput,
  ctx?: EndpointContext,
): Promise<GroupNicknameResult> {
  try {
    const user = ctx?.initData?.user;
    if (!user) {
      throw new EndpointError("User identity is unavailable", { code: "NO_USER" });
    }

    const nickname = nicknameOf(user);
    return resolveGroupStatus(user, nickname);
  } catch (error) {
    await notifyError("getGroupNickname", error);
    throw error;
  }
}
