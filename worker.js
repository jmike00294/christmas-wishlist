import { onRequest } from "./functions/api/[[path]].js";

import { refreshNextPrice } from "./functions/daily-prices.js";

export default {
  async scheduled(controller, env, ctx) {
    const result = await refreshNextPrice(env.DB, new Date(controller.scheduledTime));
    console.log("Daily wishlist price check:", result.status);
  },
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
