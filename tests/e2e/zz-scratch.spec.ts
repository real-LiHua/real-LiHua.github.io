import type { Page } from "@playwright/test";

const passthrough = (page: Page): Page => page;
export { passthrough };
