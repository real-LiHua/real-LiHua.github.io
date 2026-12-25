import React, { useEffect, useState, type JSX } from "react";
import Giscus from "@giscus/react";

import { giscusConfig } from "../lib/comments-config";
import { isTelegram } from "../lib/telegram";

type GiscusTheme = "light" | "dark";

const readTheme = (): GiscusTheme =>
  document.documentElement.classList.contains("dark") ? "dark" : "light";

export default function GiscusComments(): JSX.Element {
  const [theme, setTheme] = useState<GiscusTheme>("light");

  useEffect(() => {
    const sync = (): void => {
      setTheme(readTheme());
    };
    sync();

    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributeFilter: ["class"], attributes: true });

    const media = window.matchMedia("(prefers-color-scheme: dark)"),
      onMedia = (): void => {
        if (localStorage.getItem("reader-theme") === null) {
          sync();
        }
      };
    media.addEventListener("change", onMedia);

    return (): void => {
      observer.disconnect();
      media.removeEventListener("change", onMedia);
    };
  }, []);

  // Inside the Telegram Mini App, TelegramComments renders the merged giscus +
  // Telegram flow, so the giscus input box must not appear here.
  // Regular browsers render giscus normally.
  if (isTelegram()) {
    return null as unknown as JSX.Element;
  }

  return (
    <Giscus
      repo={giscusConfig.repo}
      repoId={giscusConfig.repoId}
      category={giscusConfig.category}
      categoryId={giscusConfig.categoryId}
      mapping={giscusConfig.mapping}
      strict={giscusConfig.strict}
      reactionsEnabled={giscusConfig.reactionsEnabled}
      emitMetadata={giscusConfig.emitMetadata}
      inputPosition={giscusConfig.inputPosition}
      theme={theme}
      lang={giscusConfig.lang}
      loading="lazy"
    />
  );
}
