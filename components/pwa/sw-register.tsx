"use client";

import { useEffect } from "react";

export function SwRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;

    // Was a worker already in charge when this page loaded? Then a worker
    // taking over now means a new version has arrived, and the page is
    // reloaded once to pick it up. On a first visit nothing is reloaded, and
    // `reloading` makes sure one page can never reload twice.
    //
    // The old code listened for any worker reaching "activated" and reloaded
    // whenever it saw one. That could reload the page over and over, which is
    // what left Chrome sitting on a screen that never finished loading.
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;

    const onControllerChange = () => {
      if (!hadController || reloading) return;
      reloading = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    const onLoad = () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    };
    if (document.readyState === "complete") onLoad();
    else window.addEventListener("load", onLoad);

    return () => {
      window.removeEventListener("load", onLoad);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  return null;
}
