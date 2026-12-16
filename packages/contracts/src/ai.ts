import { z } from "zod";

// Mirrors packages/proto/kit/ai/v1/ai.proto (HTTP/JSON-facing shape for web & mobile).
export const GenerateRequestSchema = z.object({
	prompt: z.string().min(1),
	model: z.string().optional(),
	maxTokens: z.number().int().positive().optional(),
});
export type GenerateRequest = z.infer<typeof GenerateRequestSchema>;

export const GenerateResponseSchema = z.object({
	text: z.string(),
	model: z.string(),
});
export type GenerateResponse = z.infer<typeof GenerateResponseSchema>;

export const GenerateStreamResponseSchema = z.object({
	delta: z.string(),
	done: z.boolean(),
});
export type GenerateStreamResponse = z.infer<
	typeof GenerateStreamResponseSchema
>;

export const GenerateStreamRequestSchema = GenerateRequestSchema;
export type GenerateStreamRequest = GenerateRequest;
