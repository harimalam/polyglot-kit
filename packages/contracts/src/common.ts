import { z } from "zod";

/** The JSON body the API returns for any error (see apps/api). Shared so clients can type it. */
export const ErrorBodySchema = z.object({
	statusCode: z.number().int(),
	message: z.union([z.string(), z.array(z.string())]),
	error: z.string().optional(),
});
export type ErrorBody = z.infer<typeof ErrorBodySchema>;
