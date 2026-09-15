import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "./index.css";
import App from "./App.jsx";

/* One user, one tab at a time, and nothing on the server changes except
   through this app — so cached data is trustworthy for a good while and
   refetching it on every window focus would be pure noise. A CV document that
   has been read once stays readable for the session; the index is allowed to
   go stale sooner because it is cheap to refresh.

   retry: 1 covers a dropped connection without turning a real 4xx into four
   identical failures, and a 401 is never retried because the answer will not
   change until the user signs in again. */
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 30 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: (count, error) => !error?.unauthorized && count < 1,
    },
    mutations: { retry: 0 },
  },
});

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
