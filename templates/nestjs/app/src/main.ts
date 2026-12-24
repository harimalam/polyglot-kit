import { ConsoleLogger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { type NestNodeApplication, NodeAdapter } from "@nestjs/platform-node";
import helmet from "helmet";
import { AppModule } from "./app.module.js";
import { accessLog } from "./common/access-log.js";
import { requestId } from "./common/request-id.js";
import { type Env, parseOrigins } from "./config/env.js";

async function bootstrap() {
	// If this runs behind a reverse proxy / load balancer, pass
	// { trustProxy: "loopback" | "<proxy CIDR>" } so req.ip/protocol are the client's.
	const app = await NestFactory.create<NestNodeApplication>(
		AppModule,
		new NodeAdapter(),
		{
			// One JSON object per line on stdout: the platform collects it, no log files in the process.
			logger: new ConsoleLogger({
				json: process.env.NODE_ENV === "production",
				redact: ["password", "authorization", "token", "secret"],
			}),
		},
	);
	const config = app.get(ConfigService<Env, true>);
	// SIGTERM/SIGINT -> graceful close (needed for containers and `turbo dev` restarts).
	app.enableShutdownHooks();
	app.use(requestId);
	app.use(accessLog);
	// Security headers (an API returns JSON, so the default CSP is already tight enough).
	app.use(helmet());
	// Browsers on another origin (apps/web) and desktop webviews need CORS; native mobile does not.
	app.enableCors({
		origin: parseOrigins(
			config.get("CORS_ORIGINS"),
			config.get("CORS_EXTRA_ORIGINS"),
		),
	});
	// Node's default keep-alive is 5s; keep it above the load balancer's idle timeout
	// (commonly 60s) to avoid sporadic 502s.
	app.getHttpServer().keepAliveTimeout = 72_000;
	await app.listen(config.get("PORT"));
}
await bootstrap();
