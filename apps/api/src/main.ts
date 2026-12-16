import { NestFactory } from "@nestjs/core";
import { type NestNodeApplication, NodeAdapter } from "@nestjs/platform-node";
import { AppModule } from "./app.module.js";

async function bootstrap() {
	// If this runs behind a reverse proxy / load balancer, pass
	// { trustProxy: "loopback" | "<proxy CIDR>" } so req.ip/protocol are the client's.
	const app = await NestFactory.create<NestNodeApplication>(
		AppModule,
		new NodeAdapter(),
	);
	// SIGTERM/SIGINT -> graceful close (needed for containers and `turbo dev` restarts).
	app.enableShutdownHooks();
	// Browsers on another origin (apps/web) need CORS; native mobile does not.
	app.enableCors({
		origin: (process.env.CORS_ORIGINS ?? "http://localhost:3000").split(","),
	});
	// Node's default keep-alive is 5s; keep it above the load balancer's idle timeout
	// (commonly 60s) to avoid sporadic 502s.
	app.getHttpServer().keepAliveTimeout = 72_000;
	await app.listen(process.env.PORT ?? 3001);
}
await bootstrap();
