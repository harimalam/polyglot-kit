import { createHash } from "node:crypto";
import { Controller, Get, Header, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { SkipThrottle } from "@nestjs/throttler";
import type { Env } from "../config/env.js";
import { buildOpenApi } from "./openapi.js";

// Swagger UI is loaded from a CDN, pinned and integrity-checked, so the API image carries no UI code.
const UI = "https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14";
const INIT =
	'SwaggerUIBundle({ url: "/openapi.json", dom_id: "#ui", deepLinking: true });';
const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>API docs</title>
<link rel="stylesheet" href="${UI}/swagger-ui.css" integrity="sha384-wxLW6kwyHktdDGr6Pv1zgm/VGJh99lfUbzSn6HNHBENZlCN7W602k9VkGdxuFvPn" crossorigin="anonymous">
</head><body><div id="ui"></div>
<script src="${UI}/swagger-ui-bundle.js" integrity="sha384-wmyclcVGX/WhUkdkATwhaK1X1JtiNrr2EoYJ+diV3vj4v6OC5yCeSu+yW13SYJep" crossorigin="anonymous"></script>
<script>${INIT}</script></body></html>`;
// Only this page's own script (by hash) and the pinned CDN may run; helmet's CSP stays tight elsewhere.
const CSP = [
	"default-src 'self'",
	`script-src https://cdn.jsdelivr.net 'sha256-${createHash("sha256").update(INIT).digest("base64")}'`,
	"style-src https://cdn.jsdelivr.net 'unsafe-inline'",
	"img-src 'self' data:",
].join("; ");

/**
 * `GET /openapi.json` and `GET /docs`. On by default outside production; set DOCS_ENABLED=true to
 * expose them in production, or false to hide them elsewhere. Disabled means a plain 404.
 */
@SkipThrottle()
@Controller()
export class DocsController {
	private readonly enabled: boolean;

	constructor(config: ConfigService<Env, true>) {
		this.enabled =
			config.get("DOCS_ENABLED") ?? config.get("NODE_ENV") !== "production";
	}

	@Get("openapi.json")
	spec() {
		this.assertEnabled();
		return buildOpenApi();
	}

	@Get("docs")
	@Header("Content-Type", "text/html; charset=utf-8")
	@Header("Content-Security-Policy", CSP)
	page() {
		this.assertEnabled();
		return PAGE;
	}

	private assertEnabled() {
		if (!this.enabled) throw new NotFoundException();
	}
}
