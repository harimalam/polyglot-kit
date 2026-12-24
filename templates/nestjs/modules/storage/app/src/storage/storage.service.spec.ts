import { S3Client } from "@aws-sdk/client-s3";
import {
	BadRequestException,
	ServiceUnavailableException,
} from "@nestjs/common";
import { StorageService } from "./storage.module.js";

const client = () =>
	new S3Client({
		region: "us-east-1",
		endpoint: "http://127.0.0.1:9000",
		forcePathStyle: true,
		credentials: { accessKeyId: "k", secretAccessKey: "s" },
	});

describe("StorageService", () => {
	it("is disabled and refuses clearly without configuration", () => {
		const storage = new StorageService(null, undefined);
		expect(storage.enabled).toBe(false);
		expect(() => storage.presignUpload("a.txt", "text/plain")).toThrow(
			ServiceUnavailableException,
		);
	});

	it("signs an upload URL that carries the bucket, key and expiry", async () => {
		const storage = new StorageService(client(), "uploads");
		const url = new URL(
			await storage.presignUpload("users/1/a.png", "image/png", 60),
		);
		expect(url.origin).toBe("http://127.0.0.1:9000");
		expect(url.pathname).toBe("/uploads/users/1/a.png");
		expect(url.searchParams.get("X-Amz-Expires")).toBe("60");
		expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
	});

	it.each(["../etc/passwd", "/abs", "a/../b", "a b", "a\nb", ""])(
		"rejects the unsafe key %j",
		(key) => {
			const storage = new StorageService(client(), "uploads");
			expect(() => storage.presignDownload(key)).toThrow(BadRequestException);
		},
	);
});
