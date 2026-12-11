import { onRequest } from "./functions/api/[[path]].js";

export default {
  async fetch(request, env, ctx) {
    const pathname = new URL(request.url).pathname;
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return onRequest({
        request,
        env,
        params: { path: pathname.slice(5).split("/").filter(Boolean) },
        waitUntil: ctx.waitUntil.bind(ctx),
      });
    }
    return env.ASSETS.fetch(request);
  },
};
