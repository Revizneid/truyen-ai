const worker = {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    const auth = request.headers.get("authorization") || "";
    const expected = `Bearer ${env.GATEWAY_SECRET || ""}`;
    if (!env.GATEWAY_SECRET || auth !== expected) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    try {
      const body = await request.json();
      const model =
        typeof body.model === "string" && body.model.trim()
          ? body.model.trim()
          : "@cf/black-forest-labs/flux-1-schnell";

      const steps = Math.max(1, Math.min(8, Number(body.steps || body.num_steps) || 4));
      const aiInput = model.includes("flux")
        ? {
            prompt: String(body.prompt || "").slice(0, 2048),
            steps,
          }
        : {
            prompt: String(body.prompt || "").slice(0, 2048),
            num_steps: steps,
            ...(body.width ? { width: Number(body.width) } : {}),
            ...(body.height ? { height: Number(body.height) } : {}),
          };

      const result = await env.AI.run(model, aiInput);

      if (result instanceof ReadableStream || result instanceof Uint8Array || result instanceof ArrayBuffer) {
        return new Response(result, {
          headers: { "Content-Type": "image/png" },
        });
      }

      if (result && typeof result === "object" && typeof result.image === "string") {
        return new Response(JSON.stringify({ result }), {
          headers: { "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ result }), {
        headers: { "Content-Type": "application/json" },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return new Response(JSON.stringify({ error: message }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
  },
};

export default worker;

