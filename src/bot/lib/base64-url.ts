import { Base64 } from "js-base64";

/**
 * Encodes a string as unpadded base64url over its UTF-8 bytes.
 *
 * The bot runtime has no `btoa` global; js-base64 ships a btoa polyfill and
 * `encodeURL` emits URL-safe characters without padding, so the result is
 * safe for Telegram's `startapp` parameter.
 *
 * @param {string} value - Text to encode.
 * @returns {string} The URL-safe, unpadded base64 representation of the UTF-8 bytes.
 */
export const toBase64Url = (value: string): string => Base64.encodeURL(value);
