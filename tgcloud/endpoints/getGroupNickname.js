import { api, EndpointError } from "sdk";

const GROUP_ID = -1002025381790;
const IN_GROUP_STATUSES = new Set(["creator", "administrator", "member", "restricted"]);

const nicknameOf = (user) => {
  if (!user || typeof user !== "object") return "未知用户";
  const first = typeof user.first_name === "string" ? user.first_name.trim() : "";
  const last = typeof user.last_name === "string" ? user.last_name.trim() : "";
  const full = [first, last].filter(Boolean).join(" ").trim();
  if (full) return full;
  const username = typeof user.username === "string" ? user.username.trim() : "";
  if (username) return `@${username}`;
  return "未知用户";
};

export default async function (_input, ctx) {
  const user = ctx.initData?.user;
  if (!user || typeof user.id !== "number") {
    throw new EndpointError("User identity is unavailable", { code: "NO_USER" });
  }

  const nickname = nicknameOf(user);
  try {
    const member = await api.getChatMember({ chat_id: GROUP_ID, user_id: user.id });
    const status = typeof member?.status === "string" ? member.status : "";
    return { inGroup: IN_GROUP_STATUSES.has(status), nickname, status };
  } catch (error) {
    // If the bot cannot see the user/chat, report a non-fatal check failure so
    // the Mini App can show an honest state instead of guessing.
    return {
      inGroup: false,
      nickname,
      status: "unknown",
      error:
        error && typeof error.description === "string"
          ? error.description
          : "membership check failed",
    };
  }
}
