import { createRequire } from "node:module";
import path from "node:path";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import {
	type GenerateRequest,
	type GenerateResponse,
	GenerateResponseSchema,
	type GenerateStreamRequest,
	type GenerateStreamResponse,
	GenerateStreamResponseSchema,
} from "@kit/contracts";
import {
	HttpException,
	HttpStatus,
	Injectable,
	type OnModuleDestroy,
} from "@nestjs/common";

const require = createRequire(import.meta.url);

// Resolve @kit/proto through node resolution so it works in the monorepo (workspace
// symlink) and in the Docker image (pnpm deploy copy) without hard-coded relative paths.
const PROTO_ROOT = path.dirname(require.resolve("@kit/proto/package.json"));

const definition = protoLoader.loadSync("kit/ai/v1/ai.proto", {
	includeDirs: [PROTO_ROOT],
	keepCase: false, // snake_case in .proto -> camelCase in JS, matching @kit/contracts
	longs: Number,
	defaults: true,
	oneofs: true,
});

interface AiGrpcClient extends grpc.Client {
	Generate(
		req: GenerateRequest,
		options: grpc.CallOptions,
		cb: (err: grpc.ServiceError | null, res?: unknown) => void,
	): grpc.ClientUnaryCall;
	GenerateStream(
		req: GenerateStreamRequest,
		options: grpc.CallOptions,
	): grpc.ClientReadableStream<unknown>;
}

type AiGrpcClientCtor = new (
	address: string,
	credentials: grpc.ChannelCredentials,
	options?: grpc.ChannelOptions,
) => AiGrpcClient;

const { AiService: AiGrpcClientImpl } = (
	grpc.loadPackageDefinition(definition) as unknown as {
		kit: { ai: { v1: { AiService: AiGrpcClientCtor } } };
	}
).kit.ai.v1;

const UNARY_TIMEOUT_MS = Number(process.env.AI_GRPC_TIMEOUT_MS ?? 30_000);
const STREAM_TIMEOUT_MS = Number(
	process.env.AI_GRPC_STREAM_TIMEOUT_MS ?? 120_000,
);

@Injectable()
export class AiService implements OnModuleDestroy {
	private readonly client = new AiGrpcClientImpl(
		process.env.AI_GRPC_ADDRESS ?? "127.0.0.1:50051",
		grpc.credentials.createInsecure(), // in-cluster/private network; terminate TLS at the mesh
		{
			// With a dns:/// target that returns several addresses (Swarm dnsrr, a Kubernetes headless
			// Service), the default policy is pick_first: every call would stick to one replica.
			"grpc.service_config": JSON.stringify({
				loadBalancingConfig: [{ round_robin: {} }],
			}),
		},
	);

	onModuleDestroy() {
		this.client.close();
	}

	/** Readiness: can we reach the AI service's gRPC channel right now? */
	isReady(timeoutMs = 1000): Promise<boolean> {
		return new Promise((resolve) => {
			this.client.waitForReady(Date.now() + timeoutMs, (err) => resolve(!err));
		});
	}

	generate(input: GenerateRequest): Promise<GenerateResponse> {
		return new Promise((resolve, reject) => {
			this.client.Generate(
				input,
				{ deadline: Date.now() + UNARY_TIMEOUT_MS },
				(err, res) => {
					if (err) return reject(toHttpException(err));
					resolve(GenerateResponseSchema.parse(res));
				},
			);
		});
	}

	/** NDJSON stream; cancelling the HTTP response cancels the gRPC call immediately. */
	generateStream(input: GenerateStreamRequest): ReadableStream<string> {
		const call = this.client.GenerateStream(input, {
			deadline: Date.now() + STREAM_TIMEOUT_MS,
		});
		const iterator = call[Symbol.asyncIterator]();
		return new ReadableStream<string>({
			async pull(controller) {
				try {
					const { done, value } = await iterator.next();
					if (done) return controller.close();
					const chunk: GenerateStreamResponse =
						GenerateStreamResponseSchema.parse(value);
					controller.enqueue(`${JSON.stringify(chunk)}\n`);
				} catch (err) {
					controller.error(toHttpException(err));
				}
			},
			cancel() {
				call.cancel();
			},
		});
	}
}

function toHttpException(err: unknown): HttpException {
	if (err instanceof HttpException) return err;
	const code = (err as grpc.ServiceError | undefined)?.code;
	switch (code) {
		case grpc.status.UNAVAILABLE:
			return new HttpException(
				"AI service unavailable",
				HttpStatus.SERVICE_UNAVAILABLE,
			);
		case grpc.status.DEADLINE_EXCEEDED:
			return new HttpException(
				"AI service timed out",
				HttpStatus.GATEWAY_TIMEOUT,
			);
		case grpc.status.INVALID_ARGUMENT:
			return new HttpException("Invalid request", HttpStatus.BAD_REQUEST);
		default:
			return new HttpException("AI service error", HttpStatus.BAD_GATEWAY);
	}
}
