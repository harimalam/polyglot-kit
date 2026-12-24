import type { GenerateRequest, GenerateResponse } from "@kit/contracts";
import { useMutation } from "@tanstack/react-query";
import { useApiClient } from "./api-client-context";

/** One-shot completion. */
export function useGenerate() {
	const client = useApiClient();
	return useMutation<GenerateResponse, Error, GenerateRequest>({
		mutationFn: (input) => client.generate(input),
	});
}
