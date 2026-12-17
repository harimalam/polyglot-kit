import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { AiModule } from "./ai/ai.module.js";
import { AppController } from "./app.controller.js";
import { AppService } from "./app.service.js";
import { AuthModule } from "./auth/auth.module.js";
import { CacheModule } from "./cache/cache.module.js";
import { type Env, validateEnv } from "./config/env.js";
import { DatabaseModule } from "./database/database.module.js";
import { HealthModule } from "./health/health.module.js";
import { MailModule } from "./mail/mail.module.js";
import { StorageModule } from "./storage/storage.module.js";

@Module({
	imports: [
		// Validated once at boot; available everywhere through ConfigService<Env, true>.
		ConfigModule.forRoot({
			isGlobal: true,
			cache: true,
			validate: validateEnv,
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
		DatabaseModule,
		CacheModule,
		MailModule,
		StorageModule,
		AuthModule,
		AiModule,
		HealthModule,
	],
	controllers: [AppController],
	providers: [AppService, { provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
