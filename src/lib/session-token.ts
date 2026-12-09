import { cookies } from "next/headers";

// Auth.js names the cookie with the __Secure- prefix when AUTH_URL is https.
export async function getCurrentSessionToken(): Promise<string | null> {
  const store = await cookies();
  return (
    store.get("authjs.session-token")?.value ??
    store.get("__Secure-authjs.session-token")?.value ??
    null
  );
}
