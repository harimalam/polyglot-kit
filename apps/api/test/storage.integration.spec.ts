import { CreateBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { validateEnv } from "../src/config/env.js";
import {
	StorageModule,
	StorageService,
} from "../src/storage/storage.module.js";

/** Runs against the real service from compose.dev.yaml. Skipped unless INTEGRATION=1 (docs/api-modules.md). */
describe.skipIf(!process.env.INTEGRATION)("storage (integration)", () => {
	it("uploads and downloads through presigned URLs, then deletes", async () => {
		const moduleRef = await Test.createTestingModule({
			imports: [
				ConfigModule.forRoot({
					isGlobal: true,
					ignoreEnvFile: true,
					validate: validateEnv,
				}),
				StorageModule,
			],
		}).compile();
		await moduleRef.init();
		const storage = moduleRef.get(StorageService);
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
		await moduleRef.close();
	});
});
