import { ApiClientProvider } from "@kit/features";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { createDesktopApiClient } from "./lib/api";
import "./styles.css";

const queryClient = new QueryClient();
const apiClient = createDesktopApiClient();

// biome-ignore lint/style/noNonNullAssertion: index.html always contains #root
createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<QueryClientProvider client={queryClient}>
			<ApiClientProvider client={apiClient}>
				<App />
			</ApiClientProvider>
		</QueryClientProvider>
	</StrictMode>,
);
