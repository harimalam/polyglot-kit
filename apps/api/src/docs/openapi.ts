// The request and response shapes come from the Zod contracts, so they cannot drift. The route
// list below is written by hand; docs.controller.spec.ts fails when a controller route is missing.
// kit:begin ai-service
import {
	ErrorBodySchema,
	GenerateRequestSchema,
	GenerateResponseSchema,
	GenerateStreamResponseSchema,
} from "@kit/contracts";
import { z } from "zod";

const schema = (s: z.ZodType) => z.toJSONSchema(s, { target: "openapi-3.0" });
const error = {
	description: "Error",
	content: { "application/json": { schema: schema(ErrorBodySchema) } },
};
const json = (s: z.ZodType) => ({ "application/json": { schema: schema(s) } });
// kit:end ai-service

export function buildOpenApi() {
	return {
		openapi: "3.0.3",
		info: { title: "API", version: "1.0.0" },
		paths: {
			"/": {
				get: {
					summary: "Hello",
					responses: {
						"200": {
							description: "A greeting",
							content: { "text/plain": { schema: { type: "string" } } },
						},
					},
				},
			},
			"/healthz": {
				get: {
					summary: "Liveness",
					responses: { "200": { description: "The process is up" } },
				},
			},
			"/readyz": {
				get: {
					summary: "Readiness: every configured dependency is reachable",
					responses: {
						"200": { description: "Ready" },
						"503": { description: "A dependency is down" },
					},
				},
			},
			// kit:begin ai-service
			"/ai/generate": {
				post: {
					summary: "Generate text",
					requestBody: {
						required: true,
						content: json(GenerateRequestSchema),
					},
					responses: {
						"200": {
							description: "The generated text",
							content: json(GenerateResponseSchema),
						},
						"400": error,
					},
				},
			},
			"/ai/generate/stream": {
				post: {
					summary: "Generate text as a stream (one JSON object per line)",
					requestBody: {
						required: true,
						content: json(GenerateRequestSchema),
					},
					responses: {
						"200": {
							description: "NDJSON; each line is a GenerateStreamResponse",
							content: {
								"application/x-ndjson": {
									schema: schema(GenerateStreamResponseSchema),
								},
							},
						},
						"400": error,
					},
				},
			},
			// kit:end ai-service
		},
	};
}
