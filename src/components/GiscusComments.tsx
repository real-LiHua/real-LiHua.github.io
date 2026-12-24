import Giscus from "@giscus/react";
import { useEffect, useState } from "react";
import { giscusConfig } from "../lib/comments-config";

type GiscusTheme = "light" | "dark";

const readTheme = (): GiscusTheme =>
  document.documentElement.classList.contains("dark") ? "dark" : "light";

export default function GiscusComments() {
  const [theme, setTheme] = useState<GiscusTheme>("light");

  useEffect(() => {
    const sync = () => setTheme(readTheme());
    sync();

    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onMedia = () => {
      if (!localStorage.getItem("reader-theme")) {
        sync();
      }
    };
    media.addEventListener("change", onMedia);

    return () => {
      observer.disconnect();
      media.removeEventListener("change", onMedia);
    };
  }, []);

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
