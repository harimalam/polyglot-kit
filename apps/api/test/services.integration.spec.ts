import { CreateBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { CacheModule, CacheService } from "../src/cache/cache.module.js";
import { validateEnv } from "../src/config/env.js";
import {
	DatabaseModule,
	DatabaseService,
} from "../src/database/database.module.js";
import { MailModule, MailService } from "../src/mail/mail.module.js";
import {
	StorageModule,
	StorageService,
} from "../src/storage/storage.module.js";

/**
 * Runs against the real services from compose.dev.yaml (Postgres, Valkey, Mailpit, S3 storage).
 * Skipped unless INTEGRATION=1; see docs/development.md ("Integration tests").
 */
describe.skipIf(!process.env.INTEGRATION)("services (integration)", () => {
	let cache: CacheService;
	let mail: MailService;
	let storage: StorageService;
	let database: DatabaseService;
	let close: () => Promise<void>;

	beforeAll(async () => {
		const moduleRef = await Test.createTestingModule({
			imports: [
				ConfigModule.forRoot({
					isGlobal: true,
					ignoreEnvFile: true,
					validate: validateEnv,
				}),
				DatabaseModule,
				CacheModule,
				MailModule,
				StorageModule,
			],
		}).compile();
		await moduleRef.init();
		cache = moduleRef.get(CacheService);
		mail = moduleRef.get(MailService);
		storage = moduleRef.get(StorageService);
		database = moduleRef.get(DatabaseService);
		close = () => moduleRef.close();

		await new S3Client({
			region: "us-east-1",
			endpoint: process.env.STORAGE_ENDPOINT,
			forcePathStyle: true,
			credentials: {
				accessKeyId: String(process.env.STORAGE_ACCESS_KEY_ID),
				secretAccessKey: String(process.env.STORAGE_SECRET_ACCESS_KEY),
			},
		})
			.send(
				new CreateBucketCommand({ Bucket: String(process.env.STORAGE_BUCKET) }),
			)
			.catch(() => undefined); // already exists on a re-run
	});

	afterAll(async () => close?.());

	it("database: migrations applied and the connection answers", async () => {
		expect(await database.status()).toBe("up");
	});

	it("cache: stores JSON with a TTL and serves it back", async () => {
		expect(cache.enabled).toBe(true);
		await cache.set("it:user", { name: "Ada" }, 30);
		expect(await cache.get("it:user")).toEqual({ name: "Ada" });
		await cache.del("it:user");
		expect(await cache.get("it:user")).toBeUndefined();
		expect(await cache.status()).toBe("up");
	});

	it("mail: delivers through SMTP and Mailpit receives it", async () => {
		const subject = `integration ${Date.now()}`;
		await mail.send({ to: "ada@example.test", subject, text: "hello" });
		const base = `http://127.0.0.1:${process.env.MAILPIT_UI_PORT ?? 8025}`;
		const found = await vi.waitFor(async () => {
			const list = (await (await fetch(`${base}/api/v1/messages`)).json()) as {
				messages: { Subject: string }[];
			};
			const hit = list.messages.find((m) => m.Subject === subject);
			if (!hit) throw new Error("not delivered yet");
			return hit;
		});
		expect(found.Subject).toBe(subject);
	});

	it("storage: upload and download through presigned URLs, then delete", async () => {
		const key = `it/${Date.now()}.txt`;
		const put = await fetch(await storage.presignUpload(key, "text/plain"), {
			method: "PUT",
			headers: { "content-type": "text/plain" },
			body: "stored via presigned url",
		});
		expect(put.status).toBe(200);
		const got = await fetch(await storage.presignDownload(key));
		expect(await got.text()).toBe("stored via presigned url");
		await storage.remove(key);
		expect((await fetch(await storage.presignDownload(key))).status).toBe(404);
	});
});
