import {
	DeleteObjectCommand,
	GetObjectCommand,
	PutObjectCommand,
	S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
	BadRequestException,
	Inject,
	Injectable,
	Module,
	ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { type Env, readSecret } from "../config/env.js";

export const S3 = Symbol("S3");
export const STORAGE_BUCKET = Symbol("STORAGE_BUCKET");

const SAFE_KEY = /^[A-Za-z0-9][A-Za-z0-9._\-/]{0,511}$/;

/**
 * Object storage on any S3-compatible service. Files never pass through the API: it signs a
 * short-lived URL and the client uploads or downloads directly (presigned URLs).
 * Namespace keys by owner (`users/<id>/...`) and check ownership before signing.
 */
@Injectable()
export class StorageService {
	constructor(
		@Inject(S3) private readonly client: S3Client | null,
		@Inject(STORAGE_BUCKET) private readonly bucket: string | undefined,
	) {}

	get enabled() {
		return this.client !== null && Boolean(this.bucket);
	}

	/** A URL the client can PUT the file to; the Content-Type must match what was signed. */
	presignUpload(key: string, contentType: string, expiresInSeconds = 900) {
		return getSignedUrl(
			this.s3(),
			new PutObjectCommand({
				Bucket: this.bucketName(),
				Key: this.safeKey(key),
				ContentType: contentType,
			}),
			// Signed, so the URL only accepts an upload of exactly this type.
			{
				expiresIn: expiresInSeconds,
				signableHeaders: new Set(["content-type"]),
			},
		);
	}

	presignDownload(key: string, expiresInSeconds = 900) {
		return getSignedUrl(
			this.s3(),
			new GetObjectCommand({
				Bucket: this.bucketName(),
				Key: this.safeKey(key),
			}),
			{ expiresIn: expiresInSeconds },
		);
	}

	async remove(key: string): Promise<void> {
		await this.s3().send(
			new DeleteObjectCommand({
				Bucket: this.bucketName(),
				Key: this.safeKey(key),
			}),
		);
	}

	/** Rejects keys that could escape a prefix or confuse tooling (`..`, leading slash, odd characters). */
	private safeKey(key: string) {
		if (!SAFE_KEY.test(key) || key.split("/").some((part) => part === "..")) {
			throw new BadRequestException("Invalid storage key");
		}
		return key;
	}

	private s3(): S3Client {
		if (!this.client) {
			throw new ServiceUnavailableException(
				"Storage is not configured (set STORAGE_BUCKET and credentials)",
			);
		}
		return this.client;
	}

	private bucketName(): string {
		if (!this.bucket)
			throw new ServiceUnavailableException("STORAGE_BUCKET is not set");
		return this.bucket;
	}
}

@Module({
	providers: [
		{
			provide: S3,
			inject: [ConfigService],
			useFactory: (config: ConfigService<Env, true>) => {
				if (!config.get("STORAGE_BUCKET")) return null;
				const accessKeyId = config.get("STORAGE_ACCESS_KEY_ID");
				const secretAccessKey = readSecret(
					config.get("STORAGE_SECRET_ACCESS_KEY"),
					config.get("STORAGE_SECRET_ACCESS_KEY_FILE"),
				);
				return new S3Client({
					region: config.get("STORAGE_REGION"),
					endpoint: config.get("STORAGE_ENDPOINT"),
					forcePathStyle: config.get("STORAGE_FORCE_PATH_STYLE"),
					// The default would sign the checksum of an empty body into upload URLs.
					requestChecksumCalculation: "WHEN_REQUIRED",
					// Without explicit keys the SDK falls back to its default chain (IAM role, env, ...).
					credentials:
						accessKeyId && secretAccessKey
							? { accessKeyId, secretAccessKey }
							: undefined,
				});
			},
		},
		{
			provide: STORAGE_BUCKET,
			inject: [ConfigService],
			useFactory: (config: ConfigService<Env, true>) =>
				config.get("STORAGE_BUCKET"),
		},
		StorageService,
	],
	exports: [StorageService],
})
export class StorageModule {}
