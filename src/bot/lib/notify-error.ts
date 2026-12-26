import { api } from "sdk";

const ADMIN_CHAT_ID = Number(import.meta.env.TSDOWN_ADMIN_CHAT_ID);

export const notifyError = async (context: string, error: unknown): Promise<void> => {
  try {
    const message =
      error instanceof Error
        ? `${error.name}: ${error.message}`
        : (typeof error === "object" && error !== null && "description" in error
          ? String((error as { description?: unknown }).description)
          : String(error));
    await api.sendMessage({
      chat_id: ADMIN_CHAT_ID,
      text: `[bot error] ${context}\n${message}`.slice(0, 4096),
    });
  } catch {
    // Never let notification failures mask the original error.
  }
};
