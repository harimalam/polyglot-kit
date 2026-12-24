import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { AiModule } from "./ai/ai.module.js"; // kit:ai-service
import { AppController } from "./app.controller.js";
import { AppService } from "./app.service.js";
import { AuthModule } from "./auth/auth.module.js"; // kit:auth
import { CacheModule } from "./cache/cache.module.js"; // kit:cache
import { AllExceptionsFilter } from "./common/all-exceptions.filter.js";
import { ReadinessModule } from "./common/readiness.js";
import { type Env, validateEnv } from "./config/env.js";
import { DatabaseModule } from "./database/database.module.js"; // kit:database
import { DocsController } from "./docs/docs.controller.js";
import { HealthModule } from "./health/health.module.js";
import { MailModule } from "./mail/mail.module.js"; // kit:mail
import { PgvectorModule } from "./pgvector/pgvector.module.js"; // kit:pgvector
import { QdrantModule } from "./qdrant/qdrant.module.js"; // kit:qdrant
import { StorageModule } from "./storage/storage.module.js"; // kit:storage

@Module({
	imports: [
		// Validated once at boot; available everywhere through ConfigService<Env, true>.
		ConfigModule.forRoot({
			isGlobal: true,
			cache: true,
			validate: validateEnv,
			// Only validated values: an empty variable means unset, but process.env would still answer "".
			skipProcessEnv: true,
		}),
		ThrottlerModule.forRootAsync({
			inject: [ConfigService],
			useFactory: (config: ConfigService<Env, true>) => ({
				throttlers: [
					{
						ttl: config.get("THROTTLE_TTL_MS"),
						limit: config.get("THROTTLE_LIMIT"),
					},
				],
			}),
		}),
		ReadinessModule,
		DatabaseModule, // kit:database
		CacheModule, // kit:cache
		MailModule, // kit:mail
		StorageModule, // kit:storage
		PgvectorModule, // kit:pgvector
		QdrantModule, // kit:qdrant
		AuthModule, // kit:auth
		AiModule, // kit:ai-service
		HealthModule,
	],
	controllers: [AppController, DocsController],
	providers: [
		AppService,
		{ provide: APP_GUARD, useClass: ThrottlerGuard },
		{ provide: APP_FILTER, useClass: AllExceptionsFilter },
	],
})
export class AppModule {}
