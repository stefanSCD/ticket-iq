import { useEffect, useState } from "react";

/** Minimal History-API router: `/` (selection) and `/sessions/:id` (restorable session). */
export type Route = { name: "home" } | { name: "session"; sessionId: string };

export function parseRoute(pathname: string): Route {
  const m = /^\/sessions\/([^/]+)\/?$/.exec(pathname);
  if (m?.[1]) {
    try {
      return { name: "session", sessionId: decodeURIComponent(m[1]) };
    } catch {
      return { name: "home" };
    }
  }
  return { name: "home" };
}

export const sessionPath = (sessionId: string) => `/sessions/${encodeURIComponent(sessionId)}`;

/** Navigate without a reload, keeping the query string (mock scenario selection lives there). */
export function navigate(path: string, { replace = false } = {}) {
  const url = path + window.location.search;
  if (replace) window.history.replaceState(null, "", url);
  else window.history.pushState(null, "", url);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener("popstate", onChange);
    return () => window.removeEventListener("popstate", onChange);
  }, []);
  return route;
}
