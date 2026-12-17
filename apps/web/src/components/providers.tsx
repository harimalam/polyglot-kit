"use client";

import { ApiClientProvider } from "@kit/features";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { createWebApiClient } from "@/lib/api";

export function Providers({ children }: { children: ReactNode }) {
	const [queryClient] = useState(() => new QueryClient());
	const [apiClient] = useState(createWebApiClient);
	return (
		<QueryClientProvider client={queryClient}>
			<ApiClientProvider client={apiClient}>{children}</ApiClientProvider>
		</QueryClientProvider>
	);
}
