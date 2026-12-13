import { readFile } from "node:fs/promises";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { catalog, inspectInput, renderInput } from "./settings.mjs";
import { inspectFrame, renderSprite } from "./render.mjs";

const server = new McpServer({ name: "sprite-foundry", version: "1.0.0" }, {
  instructions: "Use render_sprite for the requested baseline. For visual review, examine its contact sheet and inspect_frame crops. Save each alternative to a new directory and keep the user's other settings fixed. Use the returned local GIF paths to show animations in chat.",
});

const json = value => ({ type: "text", text: JSON.stringify(value) });
const png = bytes => ({ type: "image", mimeType: "image/png", data: bytes.toString("base64") });
const readOnly = { readOnlyHint: true, openWorldHint: false };

server.registerTool("list_sprite_settings", {
  title: "Sprite Foundry settings",
  description: "List available palettes, matte modes, GIF backdrops, and the default local rendering settings.",
  annotations: readOnly,
}, async () => ({ content: [json(catalog)], structuredContent: catalog }));

server.registerTool("render_sprite", {
  title: "Render a sprite sheet",
  description: "Run the local Sprite Foundry engine on a video or image. Save a transparent PNG sheet, JSON atlas, animated GIF, numbered contact sheet, and reproducible settings report to a new directory. Returns local paths, per-frame gap repair counts, and the contact sheet image.",
  inputSchema: renderInput,
  annotations: { destructiveHint: false, openWorldHint: false },
}, async (args, { signal }) => {
  const result = await renderSprite(args, { signal });
  const contact = await readFile(result.paths.contactSheet, { signal });
  return { content: [json(result), png(contact)], structuredContent: result };
});

server.registerTool("inspect_frame", {
  title: "Inspect a rendered frame",
  description: "View a numbered frame from a completed render as a PNG. Optionally crop in output-frame coordinates, zoom with nearest-neighbor scaling, and pick a backdrop to reveal gaps or spill.",
  inputSchema: inspectInput,
  annotations: readOnly,
}, async (args, { signal }) => ({
  content: [png(await inspectFrame(args, { signal }))],
}));

await server.connect(new StdioServerTransport());
// Closing the transport aborts outstanding MCP calls, including their browser work.
const close = () => server.close().catch(error => console.error(error.message));
process.stdin.once("end", close);
process.once("SIGINT", close);
process.once("SIGTERM", close);
